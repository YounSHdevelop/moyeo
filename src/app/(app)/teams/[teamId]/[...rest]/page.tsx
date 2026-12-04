// 팀 안의 없는 주소 (/teams/t1/없는-메뉴) → 사이드바가 있는 팀 화면 안에서 "찾을 수 없는 화면"
// (잡히지 않으면 루트 not-found가 떠서 사이드바 없이 보인다)
import { notFound } from "next/navigation";

export default function TeamUnknownPage(): never {
  notFound();
}

export const instant = false;
