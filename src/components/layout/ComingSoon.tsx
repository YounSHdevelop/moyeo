"use client";

import { Construction } from "lucide-react";
import { EmptyState } from "@/components/ui/EmptyState";
import { Card } from "@/components/ui/Card";
import { PageBody, PageHeader } from "./PageHeader";
import { TeamPageTitle } from "./TeamPageTitle";

/** 다른 담당이 만들 화면의 임시 자리 (링크가 깨지지 않게) */
export function ComingSoon({ title }: { title: string }) {
  return (
    <PageBody>
      <TeamPageTitle page={title} />
      <PageHeader title={title} />
      <Card>
        <EmptyState icon={<Construction size={20} strokeWidth={1.75} />} title="준비 중인 화면이에요" description="곧 이 자리에서 쓸 수 있어요." />
      </Card>
    </PageBody>
  );
}
