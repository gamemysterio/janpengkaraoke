import { Link, useLocation } from "react-router-dom";
import { ArrowLeft, TriangleAlert } from "lucide-react";
import { useI18n } from "../i18n/i18n";
import {
  hasGuestStageParams,
  parseGuestStageLink,
} from "../guest/stageLink";
import { GuestStagePage } from "../pages/GuestStagePage";
import { HostProvider } from "./HostContext";
import { HostLayout } from "./HostLayout";

function InvalidGuestStageLink() {
  const { t } = useI18n();
  return (
    <div className="flex min-h-dvh flex-col" data-testid="guest-stage-invalid">
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-8">
        <section className="glass mx-auto w-full max-w-md rounded-3xl p-6 text-center sm:p-8">
          <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-rose-500/15 text-rose-300">
            <TriangleAlert size={26} />
          </div>
          <h1 className="font-display text-2xl font-semibold text-white">{t("guest.stageExpiredTitle")}</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">{t("guest.stageExpiredDesc")}</p>
          <Link to="/" className="btn btn-primary mt-6">
            <ArrowLeft size={16} />
            {t("join.backHome")}
          </Link>
        </section>
      </main>
    </div>
  );
}

/**
 * Keeps the host app (and its persistent stage players) mounted for every host
 * route, while a `/stage/<n>?h=...&g=...&t=...` link renders the guest-facing
 * live stage viewer instead so guests never create an empty host room.
 */
export function StageRouteShell() {
  const location = useLocation();
  const stageMatch = location.pathname.match(/^\/stage\/(\d+)\/?$/);
  const search = new URLSearchParams(location.search);
  const guestStageRoute = Boolean(stageMatch && hasGuestStageParams(search));

  if (guestStageRoute && stageMatch) {
    const guestStage = parseGuestStageLink(Number(stageMatch[1]), search);
    if (!guestStage) return <InvalidGuestStageLink />;
    return (
      <GuestStagePage
        key={`${guestStage.hostId}:${guestStage.groupNumber}:${guestStage.qrToken}`}
        {...guestStage}
      />
    );
  }

  return (
    <HostProvider>
      <HostLayout />
    </HostProvider>
  );
}
