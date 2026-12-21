import { Button, Result } from "antd";
import { useTranslation } from "react-i18next";
import { useSubscriptionGate } from "./store";
import { usePlan } from "../../hooks/usePlan";
import { lockTitle } from "../../helper/subscription";

// Shown instead of a work page once the subscription window has been closed.
const LockedScreen = () => {
  const { t } = useTranslation();
  const { subscription } = usePlan();
  const show = useSubscriptionGate((state) => state.show);

  return (
    <Result
      status="warning"
      title={t(lockTitle(subscription))}
      extra={
        <Button type="primary" onClick={show}>
          {t("SG_SeeOptions")}
        </Button>
      }
    />
  );
};

export default LockedScreen;
