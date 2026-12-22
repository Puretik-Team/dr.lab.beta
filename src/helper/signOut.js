import { apiCall } from "../libs/api";
import { message } from "antd";
import i18n from "i18next";
import { send } from "../control/renderer";

// In a synced lab this PC takes one of the lab's places, and signing out frees it on the server. Without
// the server the place would stay taken and the user could not sign in on another PC.
const takesAPlace = () => {
  try {
    return JSON.parse(localStorage.getItem("lab-user"))?.syncEnabled === true;
  } catch {
    return false;
  }
};

// Signing out must never leave the user stuck: an answer from the server, or an expired session (apiCall
// has removed the token by then), signs out here. Only a synced lab that can't reach the server has to wait.
export const signout = async (setSignoutLoading, setIsLogin, navigate) => {
  setSignoutLoading(true);
  try {
    const resp = await apiCall({
      pathname: `/app/logout`,
      method: "POST",
      auth: true,
      isFormData: false,
    });
    if (resp.status >= 500) throw new Error(`Server logout failed: ${resp.status}`);
  } catch (error) {
    if (takesAPlace() && localStorage.getItem("lab_token")) {
      setSignoutLoading(false);
      message.warning(i18n.t("OfflineActionDisabled"));
      return;
    }
    console.log("Server logout failed (signing out locally anyway):", error);
  }

  try {
    send({ query: "setSyncConfig", data: { enabled: false } });
  } catch (error) {
    console.log("setSyncConfig on signout failed:", error);
  }

  localStorage.removeItem("lab_token");
  localStorage.removeItem("lab-user");
  setSignoutLoading(false);
  setIsLogin(false);
  navigate(-1, { replace: true });
};
