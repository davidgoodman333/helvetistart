/** The red square with the white cross (styles: .swiss-mark in index.css). */
export default function SwissMark({ dark = false }: { dark?: boolean }) {
  return (
    <span className={`swiss-mark ${dark ? "dark" : ""}`} aria-hidden="true">
      <i />
      <b />
    </span>
  );
}
