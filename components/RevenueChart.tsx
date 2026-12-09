"use client";

import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, BarChart, Bar, Legend,
} from "recharts";
import type { MonthlyRevenue } from "@/lib/data";

function fmt(v: number) {
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(1)}M`;
  return `$${(v / 1000).toFixed(0)}k`;
}

export function RevenueAreaChart({ data }: { data: MonthlyRevenue[] }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <AreaChart data={data} margin={{ top: 5, right: 10, left: -10, bottom: 0 }}>
        <defs>
          <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%"  stopColor="#18181B" stopOpacity={0.15} />
            <stop offset="95%" stopColor="#18181B" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="#F2F0EC" />
        <XAxis dataKey="month" tick={{ fontSize: 10, fill: "#8A909A" }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
        <YAxis tickFormatter={fmt} tick={{ fontSize: 11, fill: "#8A909A" }} axisLine={false} tickLine={false} />
        <Tooltip
          formatter={(v: number) => [`$${v.toLocaleString()}`, "Revenue"]}
          contentStyle={{ background: "#fff", border: "1px solid #E7E5E1", borderRadius: 8, fontSize: 12 }}
        />
        <Area type="monotone" dataKey="revenue" stroke="#18181B" strokeWidth={2.5}
          fill="url(#rev)" dot={false} activeDot={{ r: 4, fill: "#18181B" }} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function EnrollmentsBarChart({ data }: { data: MonthlyRevenue[] }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} margin={{ top: 5, right: 10, left: -10, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#F2F0EC" vertical={false} />
        <XAxis dataKey="month" tick={{ fontSize: 10, fill: "#8A909A" }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
        <YAxis tick={{ fontSize: 11, fill: "#8A909A" }} axisLine={false} tickLine={false} />
        <Tooltip
          contentStyle={{ background: "#fff", border: "1px solid #E7E5E1", borderRadius: 8, fontSize: 12 }}
        />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <Bar dataKey="students" name="New Students" fill="#3F3F46" radius={[4, 4, 0, 0]} />
        <Bar dataKey="orders"   name="Orders"       fill="#0D9488" radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
