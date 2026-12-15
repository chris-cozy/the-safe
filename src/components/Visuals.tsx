import {
  ArrowLeftRight,
  Banknote,
  BriefcaseBusiness,
  Bus,
  Car,
  ChartNoAxesColumnIncreasing,
  Cpu,
  HeartPulse,
  Landmark,
  PiggyBank,
  ReceiptText,
  Repeat2,
  ShoppingCart,
  Ticket,
  Utensils,
  Wallet,
  type LucideIcon
} from "lucide-react";
import type { AccountType, AppData, Transaction } from "../shared/types";
import { currency, signedTransactionAmount } from "../shared/finance";

const categories: Record<string, LucideIcon> = {
  cart: ShoppingCart,
  utensils: Utensils,
  cpu: Cpu,
  repeat: Repeat2,
  receipt: ReceiptText,
  car: Car,
  ticket: Ticket,
  bus: Bus,
  briefcase: BriefcaseBusiness,
  wallet: Wallet
};
const accounts: Record<AccountType, [LucideIcon, string]> = {
  Bills: [Wallet, "#ceacfa"],
  "Personal Spending": [Landmark, "#87d3ff"],
  Savings: [PiggyBank, "#ffaac4"],
  "Emergency Fund": [HeartPulse, "#fba683"],
  Cash: [Banknote, "#5eead4"],
  Investments: [ChartNoAxesColumnIncreasing, "#87baff"],
  Other: [Landmark, "#9dbcdc"]
};

export function RowIcon({ icon: Icon, color }: { icon: LucideIcon; color: string }) {
  return (
    <span
      className="row-icon"
      style={{ backgroundColor: "color-mix(in srgb, " + color + " 22%, #152334)", color: "color-mix(in srgb, " + color + " 50%, white)" }}
    >
      <Icon size={21} />
    </span>
  );
}

export function AccountIcon({ type }: { type: AccountType }) {
  const [icon, color] = accounts[type];
  return <RowIcon icon={icon} color={color} />;
}

export function EntryIcon({ entry, data }: { entry?: Transaction; data: AppData }) {
  const category = data.categories.find((c) => c.id === entry?.categoryId);
  const icon = categories[category?.icon ?? ""] ?? (entry?.type === "income" ? BriefcaseBusiness : ReceiptText);
  return <RowIcon icon={entry ? icon : ArrowLeftRight} color={category?.color ?? "#86aee1"} />;
}

export function SignedAmount({ entry }: { entry: Transaction }) {
  const amount = signedTransactionAmount(entry);
  return (
    <strong className={"numeric" + (amount > 0 ? " positive" : "")}>
      {amount > 0 ? "+" : amount < 0 ? "−" : ""}
      {currency(Math.abs(amount || entry.amount))}
    </strong>
  );
}

export const shortDate = (date: string) => new Date(date + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });

// Fine engraved curves are only used behind the summary figures.
export function Engraving() {
  return (
    <svg className="engraving" viewBox="0 0 360 196" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth=".65">
      {Array.from({ length: 51 }, (_, i) => (
        <ellipse
          key={i}
          cx={180 + i * 1.2}
          cy={20 - i * 0.42}
          rx="165"
          ry={44 + i * 0.75}
          transform={"rotate(" + (i * 2.5 - 46) + " 220 5)"}
        />
      ))}
    </svg>
  );
}
