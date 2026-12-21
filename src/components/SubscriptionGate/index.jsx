import { useEffect, useRef, useState } from "react";
import { Modal, Button, Popover, message } from "antd";
import { WarningFilled } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { useSubscriptionGate } from "./store";
import { useRenewPlan } from "../RenewPlanModal/store";
import PopOverContent from "../../screens/SettingScreen/PopOverContent";
import { usePlan } from "../../hooks/usePlan";
import { useAppStore } from "../../libs/appStore";
import { RETRY_MS, isWorkLocked, lockTitle, nextCheckDelay } from "../../helper/subscription";
import { signout } from "../../helper/signOut";
import { fireAndForget } from "../../control/renderer";

// The window shown when work is locked, plus the timers that lock and unlock it.
// Mounted once, in ContainerV2.
const SubscriptionGate = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { setIsLogin } = useAppStore();
  const { subscription, canRenew, initUser, refreshPlan } = usePlan();
  const { locked, dismissed, refusals, setLocked, close } = useSubscriptionGate();
  const [signingOut, setSigningOut] = useState(false);
  const wasLocked = useRef(locked);
  const seenRefusals = useRef(refusals);

  useEffect(() => setLocked(isWorkLocked(subscription)), [subscription]);

  // Ask the server again when the subscription is due to end, and at least hourly. Every answer is a new
  // `subscription`, which restarts this; a failed check leaves the old one, so it is tried again.
  useEffect(() => {
    if (locked) return; // checked every minute below
    let retry;
    const timer = setTimeout(() => {
      refreshPlan();
      retry = setInterval(refreshPlan, RETRY_MS);
    }, nextCheckDelay(subscription));
    return () => {
      clearTimeout(timer);
      clearInterval(retry);
    };
  }, [subscription, locked]);

  useEffect(() => {
    window.addEventListener("online", refreshPlan);
    return () => window.removeEventListener("online", refreshPlan);
  }, []);

  useEffect(() => {
    if (refusals === seenRefusals.current) return;
    seenRefusals.current = refusals;
    refreshPlan();
  }, [refusals]);

  // Notices a renewal made on another computer.
  useEffect(() => {
    if (!locked) return;
    refreshPlan();
    const timer = setInterval(refreshPlan, 60 * 1000);
    return () => clearInterval(timer);
  }, [locked]);

  useEffect(() => {
    const unlocked = wasLocked.current && !locked;
    wasLocked.current = locked;
    if (unlocked) initUser().then(() => fireAndForget({ query: "syncNow" }));
  }, [locked]);

  // Each account updates its own subscription. NONE: it never had one, so nothing has "ended".
  const text = !canRenew ? "SG_ContactMsg" : subscription?.reason === "NONE" ? "SG_NeedMsg" : "SG_PayMsg";

  const handleSignout = async () => {
    try {
      await signout(setSigningOut, setIsLogin, navigate);
    } catch (error) {
      console.error("Error during signout:", error);
      setSigningOut(false);
      message.error(t("SomethingWentWrong"));
    }
  };

  return (
    // Above page windows (1000), below the payment window (1100).
    <Modal
      open={locked && !dismissed}
      zIndex={1050}
      centered
      footer={null}
      maskClosable={false}
      closable={!signingOut}
      keyboard={!signingOut}
      onCancel={close}
    >
      <div className="text-center pt-10">
        <div>
          <WarningFilled className="text-orange-400 text-[60px]" />
        </div>
        <b className="block mt-4 text-[16px]">{t(lockTitle(subscription))}</b>
        <p className="block !mt-2 text-[#a5a5a5]">{t(text)}</p>
        {canRenew && (
          <Button
            className="mt-8"
            type="primary"
            size="large"
            block
            onClick={() => useRenewPlan.getState().show()}
          >
            {t("SG_Update")}
          </Button>
        )}
        <Button
          className={canRenew ? "mt-3" : "mt-8"}
          size="large"
          block
          loading={signingOut}
          disabled={signingOut}
          onClick={handleSignout}
        >
          {t("SignOut")}
        </Button>
        <Popover
          placement="top"
          zIndex={1060}
          content={
            <PopOverContent
              website={"https://www.puretik.com"}
              email={"info@puretik.com"}
              phone1={"07710553120"}
              phone2={"07878111651"}
            />
          }
          trigger="click"
        >
          <Button className="mt-3" type="link">
            {t("ContactUs")}
          </Button>
        </Popover>
      </div>
    </Modal>
  );
};

export default SubscriptionGate;
