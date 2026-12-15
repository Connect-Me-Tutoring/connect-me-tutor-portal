import { getRequestConfig } from "next-intl/server";
import { getUserLocale } from "./locale";
import { namespaces } from "./config";

export default getRequestConfig(async () => {
  const locale = await getUserLocale();

  const messages = Object.fromEntries(
    await Promise.all(
      namespaces.map(async (namespace) => [
        namespace,
        (await import(`../messages/${locale}/${namespace}.json`)).default,
      ]),
    ),
  );

  return { locale, messages };
});
