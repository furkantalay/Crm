import CoachView from "./CoachView";

export const metadata = { title: "Yapay Zekâ Reklam Koçu · Dijital Bir Adam", robots: { index: false, follow: false } };

export default async function KocPage({ params }: { params: Promise<{ t: string }> }) {
  const { t } = await params;
  return <CoachView t={t} />;
}
