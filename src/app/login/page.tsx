import Link from "next/link";
import { Wordmark } from "@/components/wordmark";
import { cloudEnabled } from "@/server/supabase/config";

export const metadata = { title: "Přihlášení | Untangle" };

export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; reset?: string }>;
}) {
  const params = await searchParams;
  return (
    <main className="login-page">
      <section className="card login-card" aria-labelledby="login-title">
        <Link
          className="login-home"
          href="/welcome"
          aria-label="Untangle – zpět na úvodní stránku"
        >
          <Wordmark />
        </Link>
        <div className="eyebrow">
          {cloudEnabled() ? "PRACOVNÍ PROSTOR" : "UKÁZKOVÉ PROSTŘEDÍ"}
        </div>
        <h1 id="login-title">Vítej zpět</h1>
        {cloudEnabled() && params.reset === "done" ? (
          <p role="status">Heslo je změněné. Přihlas se novým heslem.</p>
        ) : (
          <p>Přihlas se do svého pracovního prostoru.</p>
        )}
        {cloudEnabled() ? (
          <form action="/api/auth" method="post">
            <label htmlFor="email">E-mail</label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="username"
              maxLength={254}
              required
            />
            <label htmlFor="password">Heslo</label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              maxLength={128}
              required
            />
            {params.error && (
              <p role="alert" className="inbox-feedback error">
                Přihlášení se nepodařilo. Zkontroluj údaje a zkus to znovu.
              </p>
            )}
            <button type="submit" className="primary">
              Přihlásit se
            </button>
            <Link href="/auth/password" className="login-link">
              Zapomenuté heslo
            </Link>
          </form>
        ) : (
          <Link className="button primary" href="/">
            Otevřít místní ukázku
          </Link>
        )}
        <small>
          {cloudEnabled() ? "" : "Pouze fiktivní obchodní data. "}Přístupové
          účty přidává správce.
        </small>
      </section>
    </main>
  );
}
