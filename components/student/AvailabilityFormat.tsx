"use client";

import { useTranslations } from "next-intl";
import { formatMilitaryToStandardTime } from "@/lib/utils";

// Single Availability component that takes an array and formats it
const Availability = ({
  availability,
  card = false,
}: {
  availability: { day: string; startTime: string; endTime: string }[];
  card?: boolean;
}) => {
  const t = useTranslations("student.availabilityFormat");
  const day = useTranslations("common.scheduleForm.days");

  return (
    <div>
      <ul className={card ? "text-sm text-muted-foreground" : "text-xs"}>
        {availability?.map((entry, index) => (
          <li key={index}>
            <span className="font-semibold">
              {day.has(entry.day) ? day(entry.day) : entry.day}:
            </span>{" "}
            {formatMilitaryToStandardTime(entry.startTime)}-
            {formatMilitaryToStandardTime(entry.endTime)} {t("timezone")}
          </li>
        ))}
      </ul>
    </div>
  );
};

export default Availability;
