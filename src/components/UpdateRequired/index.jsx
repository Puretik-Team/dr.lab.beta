import { useEffect, useState } from "react";
import { Button, Modal, Progress } from "antd";
import { CloudDownloadOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";

const { ipcRenderer } = window.require("electron");
const POSTPONE_MS = 15 * 60 * 1000;

// Covers the whole app, login included, while this version is too old. Decided in control/forcedUpdate.js.
const UpdateRequired = () => {
  const { t } = useTranslation();
  const [state, setState] = useState({});
  const [postponed, setPostponed] = useState("no"); // no | running | used

  useEffect(() => {
    const onState = (_, next) => setState(next);
    ipcRenderer.on("forced-update", onState);
    ipcRenderer.invoke("forced-update-state").then((now) => now && setState(now));
    return () => ipcRenderer.removeListener("forced-update", onState);
  }, []);

  useEffect(() => {
    if (postponed !== "running") return;
    const timer = setTimeout(() => setPostponed("used"), POSTPONE_MS);
    return () => clearTimeout(timer);
  }, [postponed]);

  const { required, phase, percent, canPostpone } = state;

  return (
    // Above every other window, the payment one (1100) included.
    <Modal
      open={!!required && postponed !== "running"}
      zIndex={1200}
      centered
      footer={null}
      closable={false}
      maskClosable={false}
      keyboard={false}
    >
      <div className="text-center pt-6">
        <CloudDownloadOutlined className="text-[60px]" />
        <b className="block mt-4 text-[16px]">{t("FU_Title")}</b>
        <p className="block !mt-2 text-[#a5a5a5]">{t("FU_Msg")}</p>
        <p className="block !mt-6">{t(`FU_${phase}`)}</p>
        {phase === "downloading" && <Progress percent={percent} />}
        {phase === "ready" && (
          <Button
            className="mt-4"
            type="primary"
            size="large"
            block
            onClick={() => ipcRenderer.send("forced-update-install")}
          >
            {t("FU_Restart")}
          </Button>
        )}
        {phase === "error" && (
          <Button
            className="mt-4"
            type="primary"
            size="large"
            block
            onClick={() => ipcRenderer.send("forced-update-retry")}
          >
            {t("FU_Retry")}
          </Button>
        )}
        {canPostpone && postponed === "no" && (
          <Button className="mt-3" size="large" block onClick={() => setPostponed("running")}>
            {t("FU_Postpone")}
          </Button>
        )}
        <Button className="mt-3" type="link" onClick={() => ipcRenderer.send("close-window")}>
          {t("FU_CloseApp")}
        </Button>
      </div>
    </Modal>
  );
};

export default UpdateRequired;
