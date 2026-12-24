// Keep the guest login redirect and the authenticated browser's data loader aligned.
export function isWorkspacePath(pathname: string) {
  return (
    pathname === "/" ||
    /^\/(inbox|cases|orders|customers|inventory|purchases|deliveries|settings)(\/|$)/.test(
      pathname,
    )
  );
}
