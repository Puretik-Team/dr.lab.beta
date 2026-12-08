import React, { useState } from "react";
import {
  CheckOutlined,
  CopyOutlined,
  GlobalOutlined,
  MailOutlined,
  WhatsAppOutlined,
} from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import lightLogo from "../../assets/light-logo.png";
import darkLogo from "../../assets/dark-logo.png";
import { useAppTheme } from "../../hooks/useAppThem";
import "./style.css";

const { shell, clipboard } = window.require("electron");

// Iraqi local number (07…) → international digits for wa.me / tel: (9647…).
const intl = (phone) => {
  const d = String(phone || "").replace(/\D/g, "");
  return d.startsWith("0") ? `964${d.slice(1)}` : d;
};

// The "contact us" card shown in popovers across the app (upgrade, locked features, expired plan).
// Each row opens the right app (WhatsApp, phone, mail, browser); the copy button copies the value.
// `bare`: just the contact rows, full width, no logo header (for embedding inside another card).
const PopOverContent = ({ website, email, phone, limitExceededMessage, bare }) => {
  const { t } = useTranslation();
  const { appTheme, appColors } = useAppTheme();
  const [copied, setCopied] = useState(null);
  const primary = appColors?.colorPrimary || "#9053E7";

  const rows = [
    // One phone number: the row opens WhatsApp; the small "call" pill beside it dials it. (Text, not a
    // second icon: a phone icon next to the WhatsApp one reads as the same thing twice.)
    phone && {
      key: "phone",
      icon: <WhatsAppOutlined />,
      tint: "#25D366",
      label: `${t("CU_WhatsApp")} · ${t("CU_Call")}`,
      value: phone,
      open: `https://wa.me/${intl(phone)}`,
      noCopy: true,
      actions: [{ key: "call", tint: primary, label: t("CU_Call"), open: `tel:+${intl(phone)}` }],
    },
    email && {
      key: "email",
      icon: <MailOutlined />,
      tint: primary,
      label: t("CU_Email"),
      value: email,
      open: `mailto:${email}`,
    },
    website && {
      key: "website",
      icon: <GlobalOutlined />,
      tint: primary,
      label: t("CU_Website"),
      value: website.replace(/^https?:\/\//, "").replace(/\/$/, ""),
      open: website,
    },
  ].filter(Boolean);

  const copy = (e, row) => {
    e.stopPropagation();
    clipboard.writeText(row.value);
    setCopied(row.key);
    setTimeout(() => setCopied((k) => (k === row.key ? null : k)), 1500);
  };

  return (
    <div className={bare ? "w-full" : "w-[280px]"}>
      {!bare && (
      <div
        className="flex items-center gap-3 pb-3 mb-2 border-b"
        style={{ borderColor: appColors?.colorBorder }}
      >
        <img
          src={appTheme === "dark" ? darkLogo : lightLogo}
          alt="Dr.Lab"
          className="w-[42px] h-auto shrink-0"
        />
        <div className="min-w-0">
          <p className="m-0 font-semibold text-[15px]">{t("contact_us_to_subscribe")}</p>
          <p className="m-0 text-[12px] opacity-60">{t("CU_Subtitle")}</p>
        </div>
      </div>
      )}

      {limitExceededMessage && (
        <div className="mb-2 rounded-lg px-3 py-2 text-[13px] font-medium text-red-500 bg-red-50">
          {limitExceededMessage}
        </div>
      )}

      <div className="flex flex-col gap-1">
        {rows.map((row) => (
          <div
            key={row.key}
            role={row.open ? "button" : undefined}
            tabIndex={row.open ? 0 : undefined}
            onClick={() => row.open && shell.openExternal(row.open)}
            onKeyDown={(e) => row.open && e.key === "Enter" && shell.openExternal(row.open)}
            className={`group flex items-center gap-3 rounded-xl px-2 py-2 ${
              row.open ? "contact-row cursor-pointer" : ""
            }`}
          >
            <span
              className="grid place-items-center rounded-lg shrink-0"
              style={{
                width: 34,
                height: 34,
                background: `${row.tint}1f`,
                color: row.tint,
                fontSize: 16,
              }}
            >
              {row.icon}
            </span>
            <div className="flex-1 min-w-0">
              <p className="m-0 text-[11px] opacity-60 leading-tight">{row.label}</p>
              <p className="m-0 text-[14px] font-medium truncate">
                <bdi dir="ltr">{row.value}</bdi>
              </p>
            </div>
            {row.actions?.map((a) => (
              <span
                key={a.key}
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  shell.openExternal(a.open);
                }}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.stopPropagation();
                  shell.openExternal(a.open);
                }}
                className="shrink-0 rounded-full px-3 py-1 text-[12px] font-medium cursor-pointer transition-opacity hover:opacity-80"
                style={{ background: `${a.tint}1f`, color: a.tint }}
              >
                {a.label}
              </span>
            ))}
            {!row.noCopy && (
              <span
                role="button"
                aria-label={t("CU_Copy")}
                title={t("CU_Copy")}
                tabIndex={0}
                onClick={(e) => copy(e, row)}
                onKeyDown={(e) => e.key === "Enter" && copy(e, row)}
                className="opacity-40 group-hover:opacity-70 hover:!opacity-100 focus:!opacity-100 px-1 transition-opacity"
              >
                {copied === row.key ? (
                  <CheckOutlined style={{ color: "#52c41a" }} />
                ) : (
                  <CopyOutlined />
                )}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

export default PopOverContent;
