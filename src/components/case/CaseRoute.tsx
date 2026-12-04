"use client";

import { useParams } from "next/navigation";
import { CaseView } from "./CaseView";

/** 주소의 caseId로 사건 화면을 연다 */
export function CaseRoute() {
  const params = useParams<{ caseId: string }>();
  return <CaseView key={params.caseId} caseId={decodeURIComponent(params.caseId)} />;
}
