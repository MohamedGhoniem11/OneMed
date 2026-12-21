type LogoProps = { compact?: boolean; decorative?: boolean };

export function OneMedLogo({ compact = false, decorative = false }: LogoProps) {
  return <img
    className={compact ? 'onemed-logo onemed-logo--compact' : 'onemed-logo'}
    src={compact ? '/favicon.svg' : '/onemed-wordmark.svg'}
    width={compact ? 30 : 132}
    height={compact ? 30 : 38}
    alt={decorative ? '' : 'OneMed'}
    translate="no"
    draggable={false}
  />;
}
