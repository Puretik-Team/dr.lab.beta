import React, { useEffect, useRef, useState } from "react";
import { Alert, Button, Modal, Result, Spin, Tooltip } from "antd";
import {
  CalendarOutlined,
  CheckCircleFilled,
  CloseCircleOutlined,
  CloseOutlined,
  GlobalOutlined,
  ExportOutlined,
  LoadingOutlined,
  CheckOutlined,
  CrownFilled,
  CrownOutlined,
  CustomerServiceOutlined,
  LockOutlined,
  PlusCircleOutlined,
  SafetyCertificateFilled,
} from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { useRenewPlan } from "./store";
import PopOverContent from "../../screens/SettingScreen/PopOverContent";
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

// Shown when online payment is unavailable (same details as the app's other "contact us" cards).
const CONTACT = {
  website: "https://www.puretik.com",
  email: "info@puretik.com",
  phone1: "07710553120",
  phone2: "07878111651",
};

const POLL_EVERY = 4000;
// The link lives an hour; after ~10 minutes of no answer we stop asking and say it's still processing.
const POLL_TRIES = 150;

const price = (n) => Number(n || 0).toLocaleString("en-US");

// How each plan type is presented (names come from the dictionaries, not the DB's internal names).
const PLAN_VIEW = {
  SUBSCRIPTION: { icon: CalendarOutlined, name: "RP_PlanSub", desc: "RP_PlanSubDesc", per: "RP_PerMonth" },
  PAID: { icon: CrownOutlined, name: "RP_PlanPaid", desc: "RP_PlanPaidDesc", per: "RP_OneTime" },
};

// `single`: the only plan on offer, so it is shown as a summary, not as a choice (no radio / check).
function PlanCard({ plan, selected, current, disabled, onSelect, colors, t, single }) {
  const view = PLAN_VIEW[plan.type] || PLAN_VIEW.SUBSCRIPTION;
  const Icon = view.icon;
  const primary = colors.colorPrimary;

  // The only plan on offer: one compact row (icon · name · price), nothing to choose.
  if (single)
    return (
      <div
        className="flex items-center gap-4 rounded-2xl px-5 py-4"
        style={{ background: colors.colorPrimaryHover, border: `1px solid ${primary}33` }}
      >
        <span
          className="grid place-items-center rounded-xl shrink-0"
          style={{ width: 48, height: 48, background: `${primary}1f`, color: primary, fontSize: 22 }}
        >
          <Icon />
        </span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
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
          <p className="m-0 mt-1 text-[13px] opacity-60" style={{ color: colors.colorText }}>
            {t(view.desc)}
          </p>
        </div>
        <div className="shrink-0 text-end" style={{ color: colors.colorText }}>
          <div className="text-[24px] font-bold leading-none tracking-tight">{price(plan.price)}</div>
          <div className="mt-1 text-[12px] opacity-60">
            {t("RP_Currency")} · {t(view.per)}
          </div>
        </div>
      </div>
    );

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

/** Screens the server can send for the plans step (GET /payment/plans → screen). */
const SCREENS = ["choose", "owned", "ownerOnly", "unavailable"];

export default function RenewPlanModal() {
  const { t } = useTranslation();
  const { open, close } = useRenewPlan();
  const { initUser } = usePlan();
  const { appColors } = useAppTheme();

  // loading | choose | unavailable | owned | ownerOnly | ownedAlready | starting | waiting | slow | cancelling | paid | failed | error
  const [state, setState] = useState("loading");
  const [plans, setPlans] = useState([]);
  const [currentPlanId, setCurrentPlanId] = useState(null);
  const [current, setCurrent] = useState(null); // the lab now: { expiredAt, Plan }
  const [planId, setPlanId] = useState(null);
  const [payment, setPayment] = useState(null); // { reference, url, planId, amount }
  const [loadError, setLoadError] = useState(null);
  const [cancelledNotice, setCancelledNotice] = useState(false);
  const [cancelError, setCancelError] = useState(false);
  const [result, setResult] = useState(null); // the lab after paying: { Plan, expiredAt }
  const [paidFull, setPaidFull] = useState(false); // the server said: the full system was bought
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
    setPaidFull(false);
    (async () => {
      try {
        const resp = await apiCall({ pathname: "/payment/plans", auth: true });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data?.error);
        // The server decides what to show (choose | owned | ownerOnly | unavailable) and what to offer.
        setPlans(data?.plans || []);
        setCurrentPlanId(data?.client?.planId ?? null);
        setCurrent(data?.client || null);
        setPlanId(data?.selectedPlanId ?? null);
        setState(SCREENS.includes(data?.screen) ? data.screen : "unavailable");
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

  /** The server says whether a payment is done (paid, failed or error) — the app never decides it. */
  const isFinal = (r) => r?.final === true;

  // The server's screen: paidMonthly / paidFull → "paid" (and which one), failed, error.
  const settled = async (r) => {
    stopPolling();
    if (r?.client) setResult(r.client);
    setPaidFull(r.screen === "paidFull");
    setState(r.screen === "paidMonthly" || r.screen === "paidFull" ? "paid" : r.screen);
    // Pull the new plan / expiry from the server (also lifts the "subscription expired" lock).
    await initUser();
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
      if (isFinal(r)) return settled(r);
      if (tries.current >= POLL_TRIES) return setState("slow");
      timer.current = setTimeout(tick, POLL_EVERY);
    };
    timer.current = setTimeout(tick, POLL_EVERY);
  };

  const checkNow = async (reference = payment?.reference) => {
    if (!reference) return;
    const r = await check(reference);
    if (isFinal(r)) settled(r);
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
      if (!resp.ok) throw Object.assign(new Error(data?.error), { code: data?.code, screen: data?.screen });
      // An earlier attempt went through after all: show that instead of charging again.
      if (data?.alreadyPaid) {
        const r = await check(data.reference);
        if (isFinal(r)) return settled(r);
        // Couldn't confirm it just now: don't claim it's paid — wait on it like any payment.
        setPayment({ reference: data.reference, url: null, planId, amount: null });
        setState("slow");
        return;
      }
      if (!data?.url) throw new Error("no url");
      setCancelledNotice(false);
      setCancelError(false);
      setPayment({ reference: data.reference, url: data.url, planId, amount: data.amount });
      setState("waiting");
      poll(data.reference);
      openCheckout(data.url, data.reference);
    } catch (e) {
      // The server refused with a screen of its own (owned, ownerOnly): show it, and refresh the app.
      if (SCREENS.includes(e?.screen)) {
        setState(e.screen);
        initUser();
        return;
      }
      // An earlier link couldn't be closed yet: a new one could be paid twice, so the server refused.
      setLoadError(t(e?.code === "STILL_OPEN" ? "RP_StillOpen" : "RP_StartError"));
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
      if (isFinal(r)) {
        await settled(r);
        return "settled";
      }
      if (r?.screen !== "cancelled") {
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
        <div>
          {/* One clear main action… */}
          {state === "slow" ? (
            <Button type="primary" size="large" block onClick={() => checkNow()} style={{ height: 48, borderRadius: 12, fontWeight: 600 }}>
              {t("RP_CheckNow")}
            </Button>
          ) : (
            <Button
              type="primary"
              size="large"
              block
              icon={<ExportOutlined />}
              onClick={() => openCheckout(payment?.url, payment?.reference)}
              style={{ height: 48, borderRadius: 12, fontWeight: 600 }}
            >
              {t("RP_OpenPayment")}
            </Button>
          )}
          {/* …then the way out and the fallback, side by side, each half the width. */}
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Button
              size="large"
              type="text"
              danger
              icon={<CloseCircleOutlined />}
              onClick={cancelPayment}
              style={{ height: 44, borderRadius: 12, fontWeight: 500 }}
            >
              {t("RP_CancelPayment")}
            </Button>
            <Button
              size="large"
              type="text"
              icon={<GlobalOutlined />}
              onClick={() => payment?.url && shell.openExternal(payment.url)}
              style={{ height: 44, borderRadius: 12, fontWeight: 500 }}
            >
              {t("RP_OpenInBrowserShort")}
            </Button>
          </div>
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
    // Unavailable: the contact rows are the way forward, so closing is only a quiet secondary button.
    if (state === "unavailable" || state === "ownerOnly")
      return (
        <Button size="large" block onClick={close} style={{ height: 44, borderRadius: 12 }}>
          {t("RP_Done")}
        </Button>
      );
    const fullDone = state === "paid" && paidFull;
    return (
      <Button
        type="primary"
        size="large"
        block
        onClick={close}
        style={fullDone ? { height: 48, borderRadius: 12, fontWeight: 600 } : undefined}
      >
        {t(fullDone ? "RP_StartUsing" : "RP_Done")}
      </Button>
    );
  };


  // The dates come from the server (the same rule it renews with): from = the running subscription's end
  // date the month is added to, or null when the month starts today.
  const fmt = (d) => dayjs(d).format("YYYY/MM/DD");
  const stackNote =
    selected?.until
      ? selected.from
        ? t("RP_StackNote", { from: fmt(selected.from), to: fmt(selected.until) })
        : t("RP_StartNote", { to: fmt(selected.until) })
      : null;

  return (
    <Modal
      open={open}
      onCancel={onClose}
      closable={state !== "cancelling" && state !== "starting"}
      closeIcon={
        waiting ? (
          <Tooltip title={t("RP_CancelPayment")}>
            <CloseOutlined />
          </Tooltip>
        ) : undefined
      }
      centered
      width={560}
      zIndex={1100}
      maskClosable={false}
      keyboard={state !== "cancelling"}
      footer={footer()}
      styles={{ content: { borderRadius: 20, padding: 28 } }}
    >
      <div className="mb-5">
        <h2 className="m-0 text-[20px] font-bold">{t("RP_Title")}</h2>
        {choosing && plans.length > 1 && <p className="mt-1 mb-0 opacity-70">{t("RP_Subtitle")}</p>}
      </div>

      {state === "loading" && (
        <div className="py-12 text-center">
          <Spin />
        </div>
      )}

      {state === "unavailable" && (
        // Online payment is off (or unreachable): say so plainly and put the ways to reach us right here.
        <div>
          <div className="text-center pb-4">
            <span
              className="inline-grid place-items-center rounded-full"
              style={{ width: 64, height: 64, background: `${appColors.colorPrimary}1a` }}
            >
              <CustomerServiceOutlined style={{ fontSize: 28, color: appColors.colorPrimary }} />
            </span>
            <p className="mt-4 mb-0 text-[17px] font-semibold">{t("RP_UnavailableTitle")}</p>
            <p className="mt-1 mb-0 text-[14px] leading-relaxed" style={{ opacity: 0.7 }}>
              {loadError || t("RP_Unavailable")}
            </p>
          </div>
          <div
            className="rounded-2xl p-2"
            style={{ border: `1px solid ${appColors.colorBorder}` }}
          >
            <PopOverContent
              bare
              website={CONTACT.website}
              email={CONTACT.email}
              phone1={CONTACT.phone1}
              phone2={CONTACT.phone2}
            />
          </div>
        </div>
      )}

      {state === "ownerOnly" && (
        // A staff account: renewing is the owner's call — tell them who to ask.
        <div className="text-center py-6">
          <span
            className="inline-grid place-items-center rounded-full"
            style={{ width: 64, height: 64, background: `${appColors.colorPrimary}1a` }}
          >
            <LockOutlined style={{ fontSize: 28, color: appColors.colorPrimary }} />
          </span>
          <p className="mt-4 mb-0 text-[17px] font-semibold">{t("RP_OwnerOnlyTitle")}</p>
          <p className="mt-1 mb-0 text-[14px] leading-relaxed" style={{ opacity: 0.7 }}>
            {t("RP_OwnerOnly")}
          </p>
        </div>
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
                single={plans.length === 1}
              />
            ))}
          </div>
          {stackNote && (
            // Subscriptions add up: say exactly what this payment does to the end date.
            <div
              className="mt-3 flex items-start gap-2 px-1 text-[15px] leading-relaxed"
            >
              <PlusCircleOutlined style={{ color: appColors.colorPrimary, fontSize: 18, marginTop: 4 }} />
              <span>{stackNote}</span>
            </div>
          )}
        </div>
      )}

      {waiting && (
        <div>
          {cancelError && (
            <Alert className="mb-4" type="error" showIcon message={t("RP_CancelFailed")} />
          )}
          {state === "waiting" ? (
            // The status, in one place: what is happening, what it is for, and that nothing else is needed.
            <div className="pt-2 pb-4 text-center">
              <span
                className="inline-grid place-items-center rounded-full"
                style={{ width: 64, height: 64, background: `${appColors.colorPrimary}1a` }}
              >
                <LoadingOutlined spin style={{ fontSize: 28, color: appColors.colorPrimary }} />
              </span>
              <p className="mt-4 mb-0 text-[17px] font-semibold">{t("RP_WaitingTitle")}</p>
              {paying && (
                <p className="mt-1 mb-0 text-[14px]">
                  {t(view.name)} · <b>{price(payment?.amount ?? paying.price)} {t("RP_Currency")}</b>
                </p>
              )}
              <p className="mt-3 mb-0 text-[13px] leading-relaxed" style={{ opacity: 0.7 }}>
                {t("RP_AutoDetect")}
              </p>
            </div>
          ) : (
            <>
              {summary}
              <Alert type="warning" showIcon message={t("RP_Slow")} />
            </>
          )}
        </div>
      )}

      {state === "cancelling" && (
        <div className="py-10 text-center">
          <Spin size="large" />
          <p className="mt-5 mb-0">{t("RP_Cancelling")}</p>
        </div>
      )}

      {state === "paid" && paidFull && (
        // The full system, bought once: a small celebration, what it means, and what was paid.
        <div className="text-center pt-2 pb-2">
          <div className="relative inline-grid place-items-center" style={{ width: 112, height: 112 }}>
            <span
              className="absolute inset-0 rounded-full"
              style={{ background: `${appColors.colorPrimary}14` }}
            />
            <span
              className="relative grid place-items-center rounded-full"
              style={{
                width: 84,
                height: 84,
                background: "linear-gradient(135deg, #53359A 0%, #7444C9 55%, #9B6BF0 100%)",
                boxShadow: "0 10px 30px rgba(116, 68, 201, 0.35)",
              }}
            >
              <CrownFilled style={{ fontSize: 38, color: "#FFD166" }} />
            </span>
          </div>
          <p className="mt-5 mb-0 text-[22px] font-bold">{t("RP_PaidFullTitle")}</p>
          <p className="mt-2 mb-0 text-[15px] leading-relaxed" style={{ opacity: 0.7 }}>
            {t("RP_PaidFullDesc")}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {["RP_PerkForever", "RP_PerkAll", "RP_PerkOnce"].map((k) => (
              <span
                key={k}
                className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-[13px] font-medium"
                style={{ background: `${appColors.colorPrimary}14`, color: appColors.colorPrimary }}
              >
                <CheckOutlined /> {t(k)}
              </span>
            ))}
          </div>
          {(payment?.amount ?? paying?.price) ? (
            <p className="mt-5 mb-0 text-[13px]" style={{ opacity: 0.6 }}>
              {t("RP_PaidAmount")}: {price(payment?.amount ?? paying?.price)} {t("RP_Currency")}
            </p>
          ) : null}
        </div>
      )}
      {state === "paid" && !paidFull && (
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
      {state === "ownedAlready" && (
        // Paid after the lab already owned the full version: nothing was added, the team follows up.
        <Result
          status="info"
          icon={<CrownOutlined style={{ color: appColors.colorPrimary }} />}
          title={t("RP_OwnedAlreadyTitle")}
          subTitle={t("RP_OwnedAlready")}
        />
      )}
    </Modal>
  );
}
