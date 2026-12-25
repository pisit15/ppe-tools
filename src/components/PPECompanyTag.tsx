const VIZ = { primary: '#4E79A7', text: '#333333' };

/** Says which company a row belongs to when every company is listed together. */
export default function PPECompanyTag({ name }: { name: string }) {
  return (
    <span
      data-testid="company-tag"
      className="mr-1.5 inline-block whitespace-nowrap rounded px-1.5 py-0.5 align-middle text-[11px] font-semibold leading-4"
      style={{ backgroundColor: `${VIZ.primary}26`, color: VIZ.text }}
    >
      {name}
    </span>
  );
}
