"use client";
import { Suspense } from "react";
import localFont from "next/font/local";
import PermitApp from "@/components/permit/PermitApp";
import "./permit.css";

export const dynamic = "force-dynamic";
const permitFont = localFont({ src: "../../../public/fonts/NotoSansThai.ttf", variable: "--font-permit", display: "swap", weight: "100 900" });

export default function PermitPage() {
  return (
    <div className={permitFont.variable} lang="th">
      <Suspense fallback={<div className="wp-app"><p className="wp-load" role="status">กำลังเปิด Work Permit</p></div>}>
        <PermitApp />
      </Suspense>
    </div>
  );
}
