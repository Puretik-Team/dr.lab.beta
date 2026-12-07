import React, { useEffect, useRef, useState } from "react";
import { Alert, Button, Modal, Result, Spin } from "antd";
import {
  CalendarOutlined,
  CheckCircleFilled,
  CrownOutlined,
  LockOutlined,
  SafetyCertificateFilled,
} from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { useRenewPlan } from "./store";
import { apiCall } from "../../libs/api";
import { usePlan } from "../../hooks/usePlan";
import { useAppTheme } from "../../hooks/useAppThem";
import dayjs from "dayjs";

const { shell, ipcRenderer } = window.require("electron");

// Online plan payment through Wayl (server side: dr.lab-apiV2 routers/payment.js).
//
//   1. GET  /payment/plans              → plans the lab can buy, and whether online payment is open to it
//   2. POST /payment/wayl/start         → a one-hour Wayl checkout link, opened in a locked-down window
//                                         inside the app (src/control/paymentWindow.js)
//   3. GET  /payment/wayl/status/:ref   → polled while this modal is open; the server asks Wayl and applies
//                                         the plan once paid (the webhook usually does it first)
//
// SUBSCRIPTION = one month per payment. PAID = the full system, paid once, no expiry.
// Mounted once in ContainerV2; open it from anywhere with useRenewPlan.getState().show() (./store.js).

const POLL_EVERY = 4000;
// The link lives an hour; after ~10 minutes of no answer we stop asking and say it's still processing.
const POLL_TRIES = 150;

const price = (n) => Number(n || 0).toLocaleString("en-US");

// How each plan type is presented (names come from the dictionaries, not the DB's internal names).
const PLAN_VIEW = {
  SUBSCRIPTION: { icon: CalendarOutlined, name: "RP_PlanSub", desc: "RP_PlanSubDesc", per: "RP_PerMonth" },
  PAID: { icon: CrownOutlined, name: "RP_PlanPaid", desc: "RP_PlanPaidDesc", per: "RP_OneTime" },
};

function PlanCard({ plan, selected, current, disabled, onSelect, colors, t }) {
  const view = PLAN_VIEW[plan.type] || PLAN_VIEW.SUBSCRIPTION;
  const Icon = view.icon;
  const primary = colors.colorPrimary;
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onSelect}
      aria-pressed={selected}
      className="relative flex flex-col text-start rounded-2xl p-4 transition-all duration-150 focus:outline-none"
      style={{
        border: `2px solid ${selected ? primary : colors.colorBorder}`,
        background: selected ? colors.colorPrimaryHover : "transparent",
        cursor: disabled ? "default" : "pointer",
        boxShadow: selected ? `0 6px 20px ${primary}22` : "none",
      }}
    >
      <div className="flex items-start justify-between w-full">
        <span
          className="grid place-items-center rounded-xl"
          style={{ width: 40, height: 40, background: `${primary}1f`, color: primary, fontSize: 20 }}
        >
          <Icon />
        </span>
        {selected ? (
          <CheckCircleFilled style={{ color: primary, fontSize: 22 }} />
        ) : (
          <span
            className="rounded-full"
            style={{ width: 22, height: 22, border: `2px solid ${colors.colorBorder}` }}
          />
        )}
      </div>

      <div className="mt-3 flex items-center gap-2">
        <b className="text-[16px]" style={{ color: colors.colorText }}>
          {t(view.name)}
        </b>
        {current && (
          <span
            className="text-[11px] px-2 py-[1px] rounded-full"
            style={{ background: `${primary}1f`, color: primary }}
          >
            {t("RP_Current")}
          </span>
        )}
      </div>
      <p className="mt-1 text-[13px] leading-relaxed opacity-60 min-h-[40px]" style={{ color: colors.colorText }}>
        {t(view.desc)}
      </p>

      <div className="mt-3 flex items-baseline gap-1" style={{ color: colors.colorText }}>
        <span className="text-[24px] font-bold tracking-tight">{price(plan.price)}</span>
        <span className="text-[13px] opacity-60">
          {t("RP_Currency")} · {t(view.per)}
        </span>
      </div>
    </button>
  );
}

export default function RenewPlanModal() {
  const { t } = useTranslation();
  const { open, close } = useRenewPlan();
  const { initUser } = usePlan();
  const { appColors } = useAppTheme();

  // loading | choose | unavailable | owned | starting | waiting | slow | cancelling | paid | failed | error
  const [state, setState] = useState("loading");
  const [plans, setPlans] = useState([]);
  const [currentPlanId, setCurrentPlanId] = useState(null);
  const [planId, setPlanId] = useState(null);
  const [payment, setPayment] = useState(null); // { reference, url, planId, amount }
  const [loadError, setLoadError] = useState(null);
  const [cancelledNotice, setCancelledNotice] = useState(false);
  const [cancelError, setCancelError] = useState(false);
  const [result, setResult] = useState(null); // the lab after paying: { Plan, expiredAt }
  const timer = useRef(null);
  const tries = useRef(0);
  const stateRef = useRef(state);
  stateRef.current = state;

  const selected = plans.find((p) => p.id === planId);
  const paying = plans.find((p) => p.id === payment?.planId) || selected;

  const stopPolling = () => {
    clearTimeout(timer.current);
    timer.current = null;
  };

  useEffect(() => {
    if (!open) {
      stopPolling();
      return;
    }
    setState("loading");
    setPayment(null);
    setLoadError(null);
    setCancelledNotice(false);
    setCancelError(false);
    setResult(null);
    (async () => {
      try {
        const resp = await apiCall({ pathname: "/payment/plans", auth: true });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data?.error);
        const list = data?.plans || [];
        setPlans(list);
        setCurrentPlanId(data?.client?.planId ?? null);
        if (data?.client?.Plan?.type === "PAID") return setState("owned");
        const current = list.find((p) => p.id === data?.client?.planId);
        setPlanId((current || list[0])?.id ?? null);
        setState(data?.enabled && list.length ? "choose" : "unavailable");
      } catch (e) {
        setLoadError(t("SomethingWentWrong"));
        setState("unavailable");
      }
    })();
    return stopPolling;
  }, [open]);

  /** Asks the API (which asks Wayl). → { status, client } or null when unreachable. */
  const check = async (reference) => {
    try {
      const resp = await apiCall({
        pathname: `/payment/wayl/status/${encodeURIComponent(reference)}`,
        auth: true,
      });
      if (!resp.ok) return null;
      return await resp.json();
    } catch (e) {
      return null; // offline or server hiccup: keep asking
    }
  };

  const isFinal = (s) => s === "paid" || s === "failed" || s === "error";

  const settled = async (r) => {
    stopPolling();
    if (r?.client) setResult(r.client);
    setState(r.status);
    // Pull the new plan / expiry into the app (also lifts the "subscription expired" lock).
    if (r.status === "paid" || r.status === "error") await initUser();
  };

  const poll = (reference) => {
    stopPolling();
    tries.current = 0;
    const tick = async () => {
      tries.current += 1;
      const r = await check(reference);
      if (!useRenewPlan.getState().open) return;
      const now = stateRef.current;
      if (now !== "waiting" && now !== "slow") return; // cancelled meanwhile
      if (isFinal(r?.status)) return settled(r);
      if (tries.current >= POLL_TRIES) return setState("slow");
      timer.current = setTimeout(tick, POLL_EVERY);
    };
    timer.current = setTimeout(tick, POLL_EVERY);
  };

  const checkNow = async (reference = payment?.reference) => {
    if (!reference) return;
    const r = await check(reference);
    if (isFinal(r?.status)) settled(r);
    else if (stateRef.current === "slow") poll(reference);
  };

  // Show the checkout inside Dr.Lab. When it closes (paid, or closed by hand) ask the API at once; the
  // poll keeps going meanwhile, so a webhook that lands first is picked up too.
  const openCheckout = async (url, reference) => {
    try {
      const r = await ipcRenderer.invoke("open-payment-window", url);
      const now = stateRef.current;
      if (r?.reason === "already-open" || !useRenewPlan.getState().open) return;
      if (now === "waiting" || now === "slow") checkNow(reference);
    } catch (e) {
      shell.openExternal(url); // in-app window unavailable: fall back to the browser
    }
  };

  const pay = async () => {
    if (!planId) return;
    setState("starting");
    setLoadError(null);
    try {
      const resp = await apiCall({
        method: "POST",
        pathname: "/payment/wayl/start",
        data: { planId },
        auth: true,
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error);
      // An earlier attempt went through after all: show that instead of charging again.
      if (data?.alreadyPaid) {
        const r = await check(data.reference);
        return settled(r?.status ? r : { status: "paid" });
      }
      if (!data?.url) throw new Error("no url");
      setCancelledNotice(false);
      setCancelError(false);
      setPayment({ reference: data.reference, url: data.url, planId, amount: data.amount });
      setState("waiting");
      poll(data.reference);
      openCheckout(data.url, data.reference);
    } catch (e) {
      setLoadError(t("RP_StartError"));
      setState("choose");
    }
  };

  // Cancel = close the checkout window and cancel the attempt on the server (its Wayl link is closed, so it
  // can't be paid any more). The server asks Wayl first: if the card went through just before, that payment
  // is recorded instead. Returns "cancelled" | "settled" | "failed" (the cancel itself didn't go through).
  const cancelPayment = async () => {
    stopPolling();
    setCancelError(false);
    setState("cancelling");
    try {
      await ipcRenderer.invoke("close-payment-window");
    } catch (e) {}
    const reference = payment?.reference;
    if (reference) {
      let r = null;
      try {
        const resp = await apiCall({
          method: "POST",
          pathname: `/payment/wayl/cancel/${encodeURIComponent(reference)}`,
          auth: true,
        });
        r = resp.ok ? await resp.json().catch(() => null) : null;
      } catch (e) {
        r = null; // offline
      }
      if (!useRenewPlan.getState().open) return "failed";
      if (r?.status === "paid" || r?.status === "error") {
        await settled(r);
        return "settled";
      }
      // "failed" = Wayl had already closed the link: nothing was charged either.
      if (r?.status !== "cancelled" && r?.status !== "failed") {
        // Not cancelled on the server: say so, and keep watching the payment instead of pretending.
        setCancelError(true);
        setState("waiting");
        poll(reference);
        return "failed";
      }
    }
    if (!useRenewPlan.getState().open) return "cancelled";
    setPayment(null);
    setCancelledNotice(true);
    setState("choose");
    return "cancelled";
  };

  const retry = () => {
    stopPolling();
    setPayment(null);
    setLoadError(null);
    setState("choose");
  };

  // The ✕ while a payment is open cancels it (same as "cancel payment"), instead of leaving the
  // checkout window open with nobody watching it.
  const onClose = async () => {
    if (state === "waiting" || state === "slow") {
      // Close only once it is really cancelled; a payment that went through, or a cancel that failed,
      // stays on screen so the payer sees it.
      if ((await cancelPayment()) === "cancelled") close();
      return;
    }
    if (state === "cancelling" || state === "starting") return;
    close();
  };

  const choosing = state === "choose" || state === "starting";
  const waiting = state === "waiting" || state === "slow";
  const view = PLAN_VIEW[paying?.type] || PLAN_VIEW.SUBSCRIPTION;

  // What is being paid for, shown while waiting so the payer never loses track of it.
  const summary = paying && (
    <div
      className="flex items-center justify-between rounded-xl px-4 py-3 mb-4"
      style={{ background: appColors.colorPrimaryHover }}
    >
      <span className="flex items-center gap-2 font-medium">
        <span style={{ color: appColors.colorPrimary }}>
          <view.icon />
        </span>
        {t(view.name)}
      </span>
      <span className="font-semibold">
        {price(payment?.amount ?? paying.price)} {t("RP_Currency")}
      </span>
    </div>
  );

  const footer = () => {
    if (choosing)
      return (
        <div>
          <Button
            type="primary"
            size="large"
            block
            icon={<LockOutlined />}
            loading={state === "starting"}
            disabled={!selected}
            onClick={pay}
            style={{ height: 48, borderRadius: 12, fontWeight: 600 }}
          >
            {selected ? t("RP_PayAmount", { amount: price(selected.price) }) : t("RP_Pay")}
          </Button>
          {/* Trust badge: green = safe. */}
          <div className="mt-3 flex justify-center">
            <span
              className="inline-flex items-center gap-2 rounded-full px-3 py-[5px] text-[12px] font-medium"
              style={{ background: "#22A35A14", color: "#1A7F46", border: "1px solid #22A35A33" }}
            >
              <SafetyCertificateFilled style={{ color: "#22A35A", fontSize: 15 }} />
              {t("RP_SecureBy")}
              <b className="font-bold tracking-wide">Wayl</b>
            </span>
          </div>
        </div>
      );
    if (waiting)
      return (
        <div className="flex flex-col gap-1">
          {state === "slow" ? (
            <Button type="primary" size="large" block onClick={() => checkNow()}>
              {t("RP_CheckNow")}
            </Button>
          ) : (
            <Button size="large" block onClick={() => openCheckout(payment?.url, payment?.reference)}>
              {t("RP_OpenPayment")}
            </Button>
          )}
          <Button size="large" block type="text" danger onClick={cancelPayment}>
            {t("RP_CancelPayment")}
          </Button>
        </div>
      );
    if (state === "failed")
      return (
        <div className="flex gap-2">
          <Button size="large" block onClick={close}>
            {t("Cancel")}
          </Button>
          <Button type="primary" size="large" block onClick={retry}>
            {t("RP_TryAgain")}
          </Button>
        </div>
      );
    if (state === "loading" || state === "cancelling") return null;
    return (
      <Button type="primary" size="large" block onClick={close}>
        {t("RP_Done")}
      </Button>
    );
  };

  const paidFull = (result?.Plan?.type || paying?.type) === "PAID";

  return (
    <Modal
      open={open}
      onCancel={onClose}
      closable={state !== "cancelling" && state !== "starting"}
      centered
      width={choosing ? 620 : 460}
      zIndex={1100}
      maskClosable={false}
      keyboard={state !== "cancelling"}
      footer={footer()}
      styles={{ content: { borderRadius: 20, padding: 28 } }}
    >
      <div className="mb-5">
        <h2 className="m-0 text-[20px] font-bold">{t("RP_Title")}</h2>
        {choosing && <p className="mt-1 mb-0 opacity-70">{t("RP_Subtitle")}</p>}
      </div>

      {state === "loading" && (
        <div className="py-12 text-center">
          <Spin />
        </div>
      )}

      {state === "unavailable" && (
        <Alert type="info" showIcon message={loadError || t("RP_Unavailable")} />
      )}

      {state === "owned" && (
        <Result
          status="success"
          icon={<CrownOutlined style={{ color: appColors.colorPrimary }} />}
          title={t("RP_Owned")}
        />
      )}

      {choosing && (
        <div>
          {loadError && <Alert className="mb-4" type="error" showIcon message={loadError} />}
          {cancelledNotice && (
            <Alert className="mb-4" type="info" showIcon message={t("RP_Cancelled")} />
          )}
          <div className={`grid gap-3 ${plans.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
            {plans.map((p) => (
              <PlanCard
                key={p.id}
                plan={p}
                selected={p.id === planId}
                current={p.id === currentPlanId}
                disabled={state === "starting"}
                onSelect={() => setPlanId(p.id)}
                colors={appColors}
                t={t}
              />
            ))}
          </div>
        </div>
      )}

      {waiting && (
        <div>
          {cancelError && (
            <Alert className="mb-4" type="error" showIcon message={t("RP_CancelFailed")} />
          )}
          {summary}
          {state === "waiting" ? (
            <div className="py-6 text-center">
              <Spin size="large" />
              <p className="mt-5 mb-0 leading-relaxed">{t("RP_WaitingShort")}</p>
              <a
                className="inline-block mt-3 text-[12px] opacity-70"
                style={{ textDecoration: "underline", cursor: "pointer" }}
                onClick={() => payment?.url && shell.openExternal(payment.url)}
              >
                {t("RP_OpenInBrowser")}
              </a>
            </div>
          ) : (
            <Alert type="warning" showIcon message={t("RP_Slow")} />
          )}
        </div>
      )}

      {state === "cancelling" && (
        <div className="py-10 text-center">
          <Spin size="large" />
          <p className="mt-5 mb-0">{t("RP_Cancelling")}</p>
        </div>
      )}

      {state === "paid" && (
        <Result
          status="success"
          icon={
            paidFull ? <CrownOutlined style={{ color: appColors.colorPrimary }} /> : undefined
          }
          title={t(paidFull ? "RP_PaidFull" : "RP_Paid")}
          subTitle={
            !paidFull && result?.expiredAt
              ? t("RP_PaidUntil", { date: dayjs(result.expiredAt).format("YYYY/MM/DD") })
              : undefined
          }
        />
      )}
      {state === "failed" && <Result status="error" title={t("RP_Failed")} />}
      {state === "error" && <Result status="warning" title={t("RP_Error")} />}
    </Modal>
  );
}
