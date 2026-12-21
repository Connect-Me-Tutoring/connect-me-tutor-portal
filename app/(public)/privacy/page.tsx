import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("privacy");
  return { title: `${t("title")} | Connect Me`, description: t("description") };
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function List({ items }: { items: React.ReactNode[] }) {
  return (
    <ul className="list-disc space-y-1 pl-6">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}

export default async function PrivacyPage() {
  const t = await getTranslations("privacy");
  const paragraphs = (key: string) => t.raw(key) as string[];

  return (
    <main className="mx-auto max-w-3xl space-y-8 px-4 py-12 leading-relaxed">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold">{t("title")}</h1>
        <p className="text-sm opacity-60">{t("modified", { date: t("date") })}</p>
      </header>
      {paragraphs("intro").map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
      <Section title={t("collectTitle")}>
        <p>{t("collectIntro")}</p>
        <List items={paragraphs("collect")} />
        <p>{t("collectEnd")}</p>
      </Section>
      <Section title={t("whyTitle")}>
        <List items={paragraphs("why")} />
      </Section>
      <Section title={t("shareTitle")}>
        {paragraphs("share").map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
        <List items={paragraphs("providers")} />
        <p>{t("discloseIntro")}</p>
        <List items={paragraphs("disclose")} />
        <p>{t("shareEnd")}</p>
      </Section>
      <Section title={t("childrenTitle")}>
        {paragraphs("children").map((paragraph) => {
          const parts = paragraph.split("connectmego.org");
          return (
            <p key={paragraph}>
              {parts[0]}
              {parts.length > 1 && (
                <>
                  <a href="https://connectmego.org" className="underline">
                    connectmego.org
                  </a>
                  {parts[1]}
                </>
              )}
            </p>
          );
        })}
      </Section>
      <Section title={t("retentionTitle")}>
        <p>{t("retention")}</p>
      </Section>
      <Section title={t("choicesTitle")}>
        <List items={paragraphs("choices")} />
      </Section>
      <Section title={t("messagesTitle")}>
        <p>{t("messages")}</p>
      </Section>
      <Section title={t("cookiesTitle")}>
        <p>{t("cookies")}</p>
      </Section>
      <Section title={t("securityTitle")}>
        <p>{t("security")}</p>
      </Section>
      <Section title={t("outsideTitle")}>
        <p>{t("outside")}</p>
      </Section>
      <Section title={t("linksTitle")}>
        <p>{t("links")}</p>
      </Section>
      <Section title={t("changesTitle")}>
        <p>{t("changes")}</p>
      </Section>
      <Section title={t("contactTitle")}>
        <p>{t("contact")}</p>
        <List
          items={[
            <>
              {t("email")}:{" "}
              <a href="mailto:info@connectmego.org" className="underline">
                info@connectmego.org
              </a>
            </>,
            `${t("telephone")}: 1-248-916-4100`,
            <Link href="/contact" className="underline">
              {t("contactLink")}
            </Link>,
          ]}
        />
      </Section>
    </main>
  );
}
