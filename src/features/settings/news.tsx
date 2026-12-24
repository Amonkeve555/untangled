"use client";
import { Card } from "@/components/ui";
import news from "@/domain/news.json";

/** What each release brought, prepared from CHANGELOG.md by `npm run news`. */
export function News() {
  return (
    <section className="settings-workspace news" aria-label="Seznam verzí">
      {news.map((release, index) => (
        <Card key={release.version}>
          <details open={index === 0}>
            <summary>
              <h2>Verze {release.version}</h2>
              <span className="news-date">{release.date}</span>
              <span className="news-summary">{release.summary}</span>
            </summary>
            {release.groups.map((group) => (
              <div key={group.title}>
                <h3>{group.title}</h3>
                <ul>
                  {group.items.map((item) => (
                    <li key={item.lead + item.text}>
                      {item.lead && <strong>{item.lead}</strong>} {item.text}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </details>
        </Card>
      ))}
    </section>
  );
}
