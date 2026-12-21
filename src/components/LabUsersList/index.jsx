import { Avatar, Spin, Tag } from "antd";
import dayjs from "dayjs";
import { useTranslation } from "react-i18next";

// [dot and text color, label, label of the date under it]
const SUBSCRIPTIONS = {
  active: ["#389e0d", "SubActive", "SubUntil"],
  full: ["#9053E7", "SubFull"],
  free: ["#8c8c8c", "SubFree"],
  expired: ["#cf1322", "SubEnded", "SubSince"],
};

// Isolated, so right-to-left text doesn't reorder its parts.
const Day = ({ date }) => <bdi dir="ltr">{date ? dayjs(date).format("DD MMM YYYY") : "—"}</bdi>;

const Subscription = ({ subscription }) => {
  const { t } = useTranslation();
  // An older API doesn't send it.
  const known = SUBSCRIPTIONS[subscription?.status];
  if (!known) return null;
  const [color, label, dateLabel] = known;

  return (
    <div className="flex flex-col items-end gap-1 shrink-0">
      <span
        className="flex items-center gap-2 rounded-full px-3 py-[2px] text-[12px] font-medium"
        style={{ color, backgroundColor: `${color}14` }}
      >
        <span className="w-[6px] h-[6px] rounded-full" style={{ backgroundColor: color }} />
        {t(label)}
      </span>
      {dateLabel && subscription.expiredAt && (
        <span className="text-[12px] opacity-50">
          {t(dateLabel)} <Day date={subscription.expiredAt} />
        </span>
      )}
    </div>
  );
};

const LabUsersList = ({ users, loading, currentPhone, colors }) => {
  const { t } = useTranslation();

  return (
    <div className="mt-[8px] rounded-lg border" style={{ borderColor: colors.colorBorder }}>
      {loading ? (
        <div className="p-[24px] text-center">
          <Spin />
        </div>
      ) : users.length === 0 ? (
        <div className="p-[24px] text-sm opacity-50">{t("NoLabUsers")}</div>
      ) : (
        users.map((labUser, index) => (
          <div
            key={labUser.id}
            className={`flex items-center gap-4 px-[20px] py-[16px] ${index ? "border-t" : ""}`}
            style={{ borderColor: colors.colorBorder }}
          >
            <Avatar
              size={42}
              className="shrink-0 font-semibold"
              style={{ backgroundColor: colors.colorPrimaryHover, color: colors.colorPrimary }}
            >
              {labUser.name?.trim().charAt(0).toUpperCase()}
            </Avatar>

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <b className="text-[14px] truncate">{labUser.name}</b>
                {labUser.phone === currentPhone && <Tag className="m-0">{t("You")}</Tag>}
              </div>
              <div className="text-[13px] opacity-60">
                {labUser.role === "owner" ? t("Owner") : t("Operator")}
                {" · "}
                <span dir="ltr">{labUser.phone}</span>
              </div>
              <div className="text-[12px] opacity-40 mt-[2px]">
                {t("LastActive")} <Day date={labUser.lastActive} />
                {" · "}
                {t("Joined")} <Day date={labUser.createdAt} />
              </div>
            </div>

            <Subscription subscription={labUser.subscription} />
          </div>
        ))
      )}
    </div>
  );
};

export default LabUsersList;
