"use client";

import { useParams } from "next/navigation";
import { CaseRecordView } from "./CaseRecordView";

export function MyCaseRoute() {
  const params = useParams<{ caseId: string }>();
  return <CaseRecordView key={params.caseId} caseId={decodeURIComponent(params.caseId)} />;
}
