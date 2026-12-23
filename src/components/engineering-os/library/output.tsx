import { StatusBadge } from "@/components/ui/status-badge";
import type { TransferDetail } from "./words";

type Difference = NonNullable<
  TransferDetail["evidence"]
>["differences"][number];

/** Also the order they are shown in: what comes back from the server is in alphabetical order. */
const LABEL: Record<string, string> = {
  plans: "Plans",
  channel: "Channel",
  how: "How",
  buyer: "Buyer",
  qualification: "Who qualifies",
  criteria: "Rule",
  nextStep: "Next step",
  action: "Step",
  measure: "Measured by",
  unit: "What counts",
  source: "Where it is read",
  budgetCents: "Budget",
  goalConversations: "Goal, qualified conversations held",
  ceilingCents: "Most to spend on each (a target)",
  forecast: "Forecast",
  heldQualifiedConversations: "Qualified conversations held so far",
  count: "Count",
  evidence: "Evidence",
  words: "In words",
  business: "Business",
  channels: "Channels to plan",
  records: "Records so far",
  kind: "Kind",
  qualified: "Qualified",
  held: "Held",
  received: "Received",
  duplicate: "Duplicates",
  missingDeadline: "Missing a deadline",
  approvalDenied: "Approval denied",
};
const VALUE: Record<string, string> = {
  linkedin: "LinkedIn",
  paidAds: "Paid ads",
  click: "Click",
  conversation: "Conversation",
  reply: "Reply",
  bookCall: "Book a call",
  heldQualifiedConversation: "A qualified conversation that was held",
  calendarRecordMarkedHeld: "A calendar record marked as held",
  decidesOnTheFirmsBehalf: "decides for the firm",
  accountingFirm: "is an accounting firm",
  wantsReportsAutomated: "wants reports automated",
};

const ORDER = Object.keys(LABEL);
const place = (key: string) =>
  ORDER.includes(key) ? ORDER.indexOf(key) : ORDER.length;

function show(key: string, value: unknown): string {
  if (value === null)
    return key === "forecast"
      ? "None. There is nothing to base one on"
      : "Not given";
  if (Array.isArray(value))
    return value.length
      ? value.map((item) => VALUE[String(item)] ?? String(item)).join(", ")
      : "None";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number" && key.endsWith("Cents"))
    return (value / 100).toLocaleString("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0,
    });
  return VALUE[String(value)] ?? String(value);
}

const MARK = {
  wording: { label: "Different words", tone: "neutral", icon: "idle" },
  business: { label: "Differs", tone: "critical", icon: "failed" },
  missing: { label: "Missing", tone: "critical", icon: "failed" },
} as const;

/** A result, field by field, with what differs from the other side marked in words as well as colour. */
export function OutputFields({
  value,
  differences = [],
  path = "",
}: {
  value: unknown;
  differences?: Difference[];
  path?: string;
}) {
  if (!value || typeof value !== "object")
    return <p className="text-sm text-muted-foreground">There is no result.</p>;
  return (
    <dl className="grid gap-3">
      {Object.entries(value)
        // An id is for the system, not for reading.
        .filter(([key]) => key !== "id" && key !== "clientId")
        .sort(([a], [b]) => place(a) - place(b))
        .map(([key, inner]) => {
          const here = path ? `${path}.${key}` : key;
          const label = LABEL[key] ?? key;
          if (
            Array.isArray(inner) &&
            inner.some((item) => item && typeof item === "object")
          ) {
            // Side by side where there is room, so two plans can be read against each other.
            return (
              <div key={here} className="@container">
                <dt className="sr-only">{label}</dt>
                <dd className="grid gap-3 @2xl:grid-cols-2">
                  {inner.map((item, index) => (
                    <div key={index} className="rounded-lg border border-border p-4">
                      <OutputFields value={item} differences={differences} path={`${here}.${index}`} />
                    </div>
                  ))}
                </dd>
              </div>
            );
          }
          if (inner && typeof inner === "object" && !Array.isArray(inner)) {
            return (
              <div key={here} className="grid gap-1.5">
                <dt className="text-sm font-medium text-strong">{label}</dt>
                <dd className="border-l-2 border-border pl-3">
                  <OutputFields
                    value={inner}
                    differences={differences}
                    path={here}
                  />
                </dd>
              </div>
            );
          }
          const found = differences.find(
            (row) => row.field === here || row.field.startsWith(`${here}.`),
          );
          return (
            <div
              key={here}
              className={
                found
                  ? found.kind === "wording"
                    ? "rounded-md bg-overlay/[0.04] p-2"
                    : "rounded-md bg-destructive/8 p-2"
                  : undefined
              }
            >
              <dt className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                {label}
                {found ? <StatusBadge {...MARK[found.kind]} /> : null}
              </dt>
              <dd className="text-[15px] leading-snug break-words text-foreground tabular-nums">
                {show(key, inner)}
              </dd>
            </div>
          );
        })}
    </dl>
  );
}
