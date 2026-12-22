import { useState } from "react";
import { Button, Checkbox, Modal } from "antd";
import { WarningFilled } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { useSwitchLab } from "./store";
import { useAppStore } from "../../libs/appStore";
import { signout } from "../../helper/signOut";
import { fireAndForget } from "../../control/renderer";

// A PC works for one lab at a time. Signing in to another lab stops here until the data of the previous
// one is deleted from this PC, or the user signs out again.
const SwitchLab = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { setIsLogin } = useAppStore();
  const otherLab = useSwitchLab((state) => state.otherLab);
  const [agreed, setAgreed] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const { patients, visits, unsent } = otherLab;

  const deleteData = () => {
    setDeleting(true);
    // Deletes the local database and restarts the app, still signed in to the new lab.
    fireAndForget({ query: "leaveLab" });
  };

  return (
    <Modal open zIndex={1050} centered footer={null} closable={false} maskClosable={false} keyboard={false}>
      <div className="text-center pt-6">
        <WarningFilled className="text-orange-400 text-[60px]" />
        <b className="block mt-4 text-[16px]">{t("SL_Title")}</b>
        <p className="block !mt-2 text-[#a5a5a5]">{t("SL_Msg", { patients, visits })}</p>
        {unsent > 0 && <p className="block !mt-2 text-red-500">{t("SL_Unsent", { count: unsent })}</p>}
        <Checkbox className="mt-4" checked={agreed} disabled={deleting} onChange={(e) => setAgreed(e.target.checked)}>
          {t("SL_Agree")}
        </Checkbox>
        <Button
          className="mt-6"
          type="primary"
          danger
          size="large"
          block
          disabled={!agreed || signingOut}
          loading={deleting}
          onClick={deleteData}
        >
          {t("SL_Delete")}
        </Button>
        <Button
          className="mt-3"
          size="large"
          block
          disabled={deleting}
          loading={signingOut}
          onClick={() => signout(setSigningOut, setIsLogin, navigate)}
        >
          {t("SignOut")}
        </Button>
      </div>
    </Modal>
  );
};

export default SwitchLab;
