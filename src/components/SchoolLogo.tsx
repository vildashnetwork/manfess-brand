export function SchoolLogo({ size = 40, className }: { size?: number; className?: string }) {
  return (
    <img
      src="/manfess-school-crest.png"
      alt="MANFESS school crest"
      width={size}
      height={size}
      className={className}
    />
  );
}
