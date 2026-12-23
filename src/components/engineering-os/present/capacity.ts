import type { Block } from "./blocks";

export type CapacityInputs = { leads: number; hoursNow: number; hoursTarget: number; rateCents: number; weeksPerYear: number };

const dollars = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const hours = (count: number) => `${count.toLocaleString("en-US")} ${count === 1 ? "hour" : "hours"}`;

/**
 * What the reporting example says about time, with its arithmetic in view. An estimate of capacity: it is not revenue,
 * and no saving is claimed, because nothing has been measured.
 */
export function capacityBlocks(inputs: CapacityInputs, estimateCents: number): Block[] {
  const { leads, hoursNow, hoursTarget, rateCents, weeksPerYear } = inputs;
  const freed = leads * (hoursNow - hoursTarget);
  return [
    { kind: "comparison", caption: "Staff time on Friday reports, each week", beforeLabel: "Today", afterLabel: "Target", changeLabel: "Could be released", rows: [{ label: `${leads} leads together`, before: hours(leads * hoursNow), after: hours(leads * hoursTarget), change: hours(freed) }, { label: "Each lead", before: hours(hoursNow), after: hours(hoursTarget), change: hours(hoursNow - hoursTarget) }] },
    {
      kind: "figures",
      figures: [
        { label: "Estimated capacity value", value: dollars(estimateCents), unit: "a year", basis: "estimated", source: "Worked out from what the client said.", note: `${freed} hours × ${dollars(rateCents)} an hour × ${weeksPerYear} weeks` },
        { label: "Cash savings", value: null, basis: "unverified", source: "Cash savings unverified. Nothing has been measured." },
      ],
    },
  ];
}
