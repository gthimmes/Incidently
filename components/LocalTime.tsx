"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

// Renders a timestamp in the viewer's own time zone. The server does not
// know the browser's zone, so it renders an unambiguous UTC time and the
// browser swaps in local time after hydration.
export default function LocalTime({
  date,
  format = "datetime",
}: {
  date: Date | string;
  format?: "datetime" | "date" | "time";
}) {
  const d = typeof date === "string" ? new Date(date) : date;
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);

  const options: Intl.DateTimeFormatOptions =
    format === "date"
      ? { month: "short", day: "numeric" }
      : format === "time"
        ? { hour: "numeric", minute: "2-digit" }
        : { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };

  const text = hydrated
    ? d.toLocaleString(undefined, options)
    : `${d.toLocaleString("en-US", { ...options, timeZone: "UTC" })}${format === "date" ? "" : " UTC"}`;

  return (
    <time dateTime={d.toISOString()} title={d.toISOString()} suppressHydrationWarning>
      {text}
    </time>
  );
}
