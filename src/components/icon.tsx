import fixtures from "@/demo/fixtures.json";
/** Icon of a workspace section by its position, or any other outline by its path. */
export function Icon({ index = 0, path }: { index?: number; path?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={path ?? fixtures.paths[index] ?? fixtures.paths[0]} />
    </svg>
  );
}
