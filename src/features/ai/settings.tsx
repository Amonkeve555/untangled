"use client";
import Link from "next/link";
import { useState } from "react";
import { Card, Button } from "@/components/ui";
import { useOwnCompany } from "@/demo/repository";
import { useAiConnection } from "./client";
export function AiSettings() {
  const ai = useAiConnection();
  const ownCompany = useOwnCompany();
  const [answer, setAnswer] = useState("");
  const hosted = ai.status?.mode === "hosted";
  const [label, help] =
    ai.status?.enabled && hosted
      ? [
          "Živá AI je zapnutá",
          "Asistent, návrhy odpovědí a položky kalkulace z e-mailu pracují s daty vybrané firmy: zakázky, nabídky, sklad, nákupy, dodavatelé a e-maily. Kontakty na osoby a soubory se AI neposílají.",
        ]
      : ai.status?.enabled
        ? [
            "Připraveno pro místní ukázku",
            "Připojení je aktivní. Používá výchozí fiktivní data, nikoli obsah vašich úprav.",
          ]
        : [
            "Živé připojení je vypnuté",
            "Asistent zatím odpovídá podle pevných pravidel. Živou AI zapíná správce na serveru.",
          ];
  return (
    <section className="ai-settings">
      <Card>
        <span className="connection-state">
          {ai.status
            ? label
            : ai.error
              ? "Stav připojení není dostupný"
              : "Ověřuji stav připojení…"}
        </span>
        <h2>{ai.status?.provider ?? "OpenRouter"} · AI asistent</h2>
        <p>{help}</p>
        <p>
          Podporujeme OpenRouter a služby s kompatibilním rozhraním pro chat.
          Přístupové údaje zůstávají na serveru; v aplikaci se nezadávají ani
          nezobrazují.
        </p>
        {hosted ? (
          <ul>
            <li>
              AI navrhuje texty a odpovědi ke kontrole, nic neschvaluje,
              neposílá ani nemění.
            </li>
            <li>
              Data jdou přes OpenRouter jen k poskytovatelům, kteří dotazy
              neukládají ani na nich netrénují. Webové vyhledávání není
              připojeno.
            </li>
            <li>
              Limit: 10 dotazů za minutu na člověka a 300 dotazů denně na firmu.
            </li>
          </ul>
        ) : (
          <ul>
            <li>
              AI navrhuje texty ke kontrole, nic neschvaluje ani neposílá.
            </li>
            <li>
              {ownCompany ? "" : "Používejte pouze fiktivní údaje. "}Webové
              vyhledávání není připojeno.
            </li>
            <li>
              Živou AI nad daty firmy musí nejdřív zapnout správce na serveru.
            </li>
          </ul>
        )}
        <Button
          primary
          disabled={!ai.status?.enabled || ai.pending}
          onClick={() =>
            void ai
              .request({
                task: "chat",
                question: hosted
                  ? "Shrň ve dvou větách, co se teď ve firmě děje."
                  : "Shrň výchozí fiktivní ukázku ve dvou větách.",
              })
              .then((answer) => {
                if (answer) setAnswer(answer);
              })
          }
        >
          {ai.pending
            ? "Ověřuji připojení…"
            : hosted
              ? "Vyzkoušet AI"
              : "Ověřit připojení na ukázce"}
        </Button>
        {ai.error && (
          <p className="inbox-feedback error" role="alert">
            {ai.error}
          </p>
        )}
        {answer && (
          <div className="ai-test-response" role="status">
            {answer}
          </div>
        )}
      </Card>
      <Link className="button" href="/settings">
        ← Ostatní integrace
      </Link>
    </section>
  );
}
