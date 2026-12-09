import { UserRoundPlus } from "lucide-react";

export type RegisteredFor = { name: string; email: string; phone: string };

// Matches the "Registering for another person?" card on the website, Stripe checkout and
// receipts. With `participant` (ticked on the course page, saved on the Stripe session as
// registered_for_*), it shows the student the purchaser registered for.
export default function OnBehalfNote({ className = "", participant }: { className?: string; participant?: RegisteredFor | null }) {
  return (
    <aside
      aria-label={participant ? "Registered for another person" : "Registering for another person"}
      className={`flex items-start gap-3 rounded-xl ${className}`}
      style={{ background: "#FAF8F3", border: `1px solid ${participant ? "#D8CCB4" : "#E5DFD3"}`, padding: "12px 14px" }}
    >
      <span
        className="grid place-items-center shrink-0 rounded-lg"
        style={{ width: 30, height: 30, background: "#fff", border: "1px solid #E5DFD3", color: "#B69A68" }}
      >
        <UserRoundPlus size={16} strokeWidth={1.75} aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p style={{ margin: 0, fontSize: 13, fontWeight: 650, color: "#171717", lineHeight: 1.35 }}>
          {participant ? "Registered for another person" : "Registering for another person?"}
        </p>
        {participant ? (
          <dl className="grid tabular" style={{ gridTemplateColumns: "auto 1fr", columnGap: 12, rowGap: 2, margin: "6px 0 0", fontSize: 12.5, lineHeight: 1.55 }}>
            <dt style={{ color: "#716B61" }}>Student</dt><dd style={{ margin: 0, color: "#171717", fontWeight: 600 }}>{participant.name}</dd>
            <dt style={{ color: "#716B61" }}>Email</dt><dd style={{ margin: 0 }}><a href={`mailto:${participant.email}`} style={{ color: "#171717" }}>{participant.email}</a></dd>
            <dt style={{ color: "#716B61" }}>Phone</dt><dd style={{ margin: 0 }}><a href={`tel:${participant.phone}`} style={{ color: "#171717" }}>{participant.phone}</a></dd>
          </dl>
        ) : (
          <p style={{ margin: "2px 0 0", fontSize: 12.5, lineHeight: 1.55, color: "#716B61" }}>
            If someone registered for another person, the <strong style={{ color: "#3d3a35", fontWeight: 600 }}>student&rsquo;s full name, email and phone number</strong> should be on file. Billing and payment may be in the purchaser&rsquo;s name.
          </p>
        )}
      </div>
    </aside>
  );
}
