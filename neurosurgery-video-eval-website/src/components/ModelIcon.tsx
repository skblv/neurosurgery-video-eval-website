import { providerLogoUrl } from "../data/evaluationLogos";
import { boothShield, sdscMark } from "../assets/logos";
import { providerLabel, type Provider } from "../data/benchmark";
import { PROVIDER_ICONS } from "../data/providerIcons";

/** Joint mark for models we trained: the SDSC swirl beside the Chicago Booth crest. */
function JointMark({ size }: { size: number }) {
  return (
    <span className="joint-mark" style={{ height: size }}>
      <img src={sdscMark} alt="" height={size} />
      <img src={boothShield} alt="" height={size - 1} className="joint-mark__shield" />
    </span>
  );
}

function UploadedMark({ provider, size }: { provider: Provider; size: number }) {
  const label = providerLabel(provider);

  return (
    <span className="model-icon" title={label}>
      <img
        src={providerLogoUrl(provider)}
        alt=""
        width={size}
        height={size}
      />
    </span>
  );
}

export function ModelIcon({ provider, size = 15 }: { provider: Provider; size?: number }) {
  if (provider === "internal") {
    return (
      <span className="model-icon" title={providerLabel("internal")}>
        <JointMark size={size} />
      </span>
    );
  }

  const icon = (Object.hasOwn(PROVIDER_ICONS, provider) ? PROVIDER_ICONS[provider] : undefined);
  if (!icon) {
    return <UploadedMark provider={provider} size={size} />;
  }

  return (
    <span className="model-icon" title={providerLabel(provider)}>
      <svg
        width={size}
        height={size}
        viewBox={icon.viewBox}
        fill={icon.hex}
        role="img"
        aria-label={icon.title}
      >
        <path d={icon.path} />
      </svg>
    </span>
  );
}
