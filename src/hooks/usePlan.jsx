import dayjs from "dayjs";
import { jwtDecode } from "jwt-decode";
import { apiCall, URL, isLegacyToken } from "../libs/api";
import { useAppStore } from "../libs/appStore";
import { message } from "antd";
import { create } from "zustand";
import useInitHeaderImage from "./useInitHeaderImage";
import { send, fireAndForget } from "../control/renderer";
import { syncCatalogUpdates } from "../screens/TemplatesScreen/api";
import { useEffect } from "react";
import { keepLastAnswer } from "../helper/subscription";
import { useSubscriptionGate } from "../components/SubscriptionGate/store";
import { useSwitchLab } from "../components/SwitchLab/store";

const usePlanState = create((set) => ({
  planType: null,
  printLimit: null,
  whatsappLimit: null,
  registerAt: null,
  subscriptionExpire: null,
  // Show any renew / upgrade button? The server decides (owner of a lab without the full version).
  canRenew: false,
  // What the server last said this account may do.
  subscription: null,
  setSubscription: (subscription) => set({ subscription }),
  setCanRenew: (canRenew) => set({ canRenew }),
  setPlanType: (planType) => set({ planType }),
  setPrintLimit: (printLimit) => set({ printLimit }),
  setWhatsappLimit: (whatsappLimit) => set({ whatsappLimit }),
  setRegisterAt: (registerAt) => set({ registerAt }),
  setSubscriptionExpire: (subscriptionExpire) => set({ subscriptionExpire }),
}));

/** Signed out: the next account must not inherit this one's plan or lock. */
export const forgetPlan = () => {
  usePlanState.setState({ planType: null, subscription: null, subscriptionExpire: null, canRenew: false });
  useSubscriptionGate.setState({ locked: false, dismissed: false });
  useSwitchLab.setState({ otherLab: undefined });
};

export const usePlan = () => {
  const {
    planType,
    printLimit,
    whatsappLimit,
    registerAt,
    subscriptionExpire,
    canRenew,
    subscription,
    setSubscription,
    setCanRenew,
    setPlanType,
    setPrintLimit,
    setWhatsappLimit,
    setSubscriptionExpire,
    setRegisterAt,
  } = usePlanState();
  const { setIsLogin } = useAppStore();
  const { fetchHeader } = useInitHeaderImage();

  const getUserData = async () => {
    try {
      const resp = await apiCall({
        method: "POST",
        pathname: "/app/user",
        isFormData: false,
        auth: true,
      });

      if (resp.ok) {
        const { token, ...answer } = await resp.json();
        // A new session that can sync, for example right after paying: keep it instead of the old one.
        if (token) localStorage.setItem("lab_token", token);
        const userData = keepLastAnswer(
          answer,
          JSON.parse(localStorage.getItem("lab-user") || "null")
        );
        const newTests = userData?.testGroups;

        // Parse testGroups if it's a JSON string
        let parsedTests = newTests;
        if (typeof newTests === "string") {
          try {
            parsedTests = JSON.parse(newTests);
          } catch (parseError) {
            console.error(
              "Failed to parse testGroups JSON string:",
              parseError
            );
            parsedTests = null;
          }
        }

        if (
          parsedTests &&
          Array.isArray(parsedTests) &&
          parsedTests.length > 0
        ) {
          // Stringify the data for SQLite storage since it contains nested objects
          const stringifiedData = parsedTests.map((testGroup) => ({
            ...testGroup,
            options:
              typeof testGroup.options === "string"
                ? testGroup.options
                : JSON.stringify(testGroup.options),
            groupTest:
              typeof testGroup.groupTest === "string"
                ? testGroup.groupTest
                : JSON.stringify(testGroup.groupTest),
          }));

          send({
            query: "addNewData",
            data: stringifiedData,
          });
        }
        return userData;
      } else if (resp.status === 404) {
        const jsonResp = await resp.json();
        message.error(jsonResp.error);
        localStorage.removeItem("lab-user");
        localStorage.removeItem("lab_token");
        setIsLogin(false);
      }
    } catch (error) {
      console.log(error);
      return null;
    }
  };

  const updateData = (userInfo) => {
    let { Plan, balance, whatsappMsgPrice, expiredAt, createdAt, canRenew, subscription } =
      JSON.parse(userInfo) || {};
    setSubscription(subscription || null);
    setCanRenew(canRenew === true);
    setPlanType(Plan?.type);
    setPrintLimit(Plan?.printLimit);
    setSubscriptionExpire(expiredAt);
    setRegisterAt(createdAt);

    let msgLimit = balance / whatsappMsgPrice;
    setWhatsappLimit(msgLimit <= 0 ? 0 : msgLimit);
  };

  const forceLegacyLogout = async (userToken) => {
    try {
      await apiCall({ method: "POST", pathname: "/app/logout", auth: true });
    } catch (error) {
      console.log(error);
    } finally {
      localStorage.removeItem("lab_token");
      localStorage.removeItem("lab-user");
      setIsLogin(false);
    }
  };

  // Only reloads the plan (no sync or header image): it runs every minute while work is locked.
  // A failed request changes nothing.
  const refreshPlan = async () => {
    const userData = await getUserData();
    if (!userData) return;
    const userInfo = JSON.stringify(userData);
    localStorage.setItem("lab-user", userInfo);
    updateData(userInfo);
  };

  const initUser = async () => {
    let userInfo = localStorage.getItem("lab-user");
    let userToken = localStorage.getItem("lab_token");

    if (userToken && isLegacyToken(userToken)) {
      // Old Client-based session — force a fresh login through the new
      // User-based flow instead of continuing to use this stale token.
      await forceLegacyLogout(userToken);
      return;
    }

    if (userToken) {
      let resp = await getUserData();
      userToken = localStorage.getItem("lab_token"); // the server may have sent a new session
      if (resp) {
        userInfo = JSON.stringify(resp);
        localStorage.setItem("lab-user", userInfo);
      }
      if (userInfo) updateData(userInfo);

      // Before anything syncs or any work screen opens: is the data on this PC this lab's?
      const claim = await send({ query: "claimLab", clientId: jwtDecode(userToken).clientId });
      if (claim.allowed === false) {
        useSwitchLab.setState({ otherLab: claim });
        return;
      }
      useSwitchLab.setState({ otherLab: null });

      // Arm or disarm multi-PC sync in the main process based on the
      // account's server-side flag. Off (or missing) = app behaves exactly
      // as before sync existed.
      const parsedUser = JSON.parse(userInfo) || {};
      send({
        query: "setSyncConfig",
        data: {
          enabled: !!parsedUser.syncEnabled,
          token: userToken,
          apiUrl: URL,
        },
      });

      // Pull in newer versions of any report designs downloaded from the
      // template catalog (no-op when offline).
      syncCatalogUpdates();

      await fetchHeader(parsedUser);
    }
  };

  useEffect(() => {
    const onOnline = () => {
      fireAndForget({ query: "syncNow" });
      syncCatalogUpdates({ force: true });
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);

  const getWhatsappUsed = () => {
    let count = 0;
    let whatsappUsed = localStorage.getItem("whatsapp-used");
    if (whatsappUsed) count = parseInt(JSON.parse(whatsappUsed), 10) || 0;
    return count;
  };

  const setWhatsappUsed = async () => {
    let whatsappUsed = getWhatsappUsed();
    localStorage.setItem("whatsapp-used", whatsappUsed + 1);
  };

  const canSendWhatsapp = () => {
    let whatsappUsed = getWhatsappUsed();
    if (whatsappUsed >= whatsappLimit && planType !== "FREE") return false;
    return true;
  };

  const getPrintUsed = () => {
    const today = dayjs().startOf("day");
    const dateStoredRaw = localStorage.getItem("print-date");
    const dateStored = dateStoredRaw
      ? dayjs(dateStoredRaw).startOf("day")
      : null;

    let count = 0;

    if (today.isAfter(dateStored, "day")) {
      localStorage.setItem("print-date", today.toISOString());
      localStorage.setItem("print-used", 0);
      return 0;
    }

    let printUsed = localStorage.getItem("print-used");
    if (printUsed) count = parseInt(printUsed, 10) || 0;
    return count;
  };

  const setPrintUsed = () => {
    if (planType !== "FREE") return;
    let printUsed = getPrintUsed();
    localStorage.setItem("print-used", printUsed + 1);
  };

  const canPrint = () => {
    if (planType !== "FREE") return true;

    const printUsed = getPrintUsed();
    const today = dayjs().startOf("day");

    const dateStoredRaw = localStorage.getItem("print-date");
    const dateStored = dateStoredRaw
      ? dayjs(dateStoredRaw).startOf("day")
      : null;

    if (!dateStored || printUsed === 0) {
      localStorage.setItem("print-date", today.toISOString());
      return true;
    }

    if (dateStored && dateStored.isSame(today, "day")) {
      return printUsed < printLimit;
    }

    if (today.isAfter(dateStored, "day")) {
      localStorage.setItem("print-date", today.toISOString());
      localStorage.setItem("print-used", 0);
      return true;
    }

    return false;
  };

  return {
    planType,
    canRenew,
    subscription,
    refreshPlan,
    printLimit,
    whatsappLimit,
    subscriptionExpire,
    registerAt,
    getWhatsappUsed,
    setWhatsappUsed,
    setPrintUsed,
    getPrintUsed,
    canPrint,
    canSendWhatsapp,
    initUser,
  };
};
