import { EventList } from "@/pages/EventsPage";
import { EmptyState } from "@/components/platform/primitives";
import { useCommunity } from "./CommunityLayout";

export default function CommunityEvents() {
  const { detail } = useCommunity();
  if (!detail.community.viewer?.canViewContent) return <EmptyState title="Events are for members" body="Join to see this community's events." />;
  return <EventList community={detail.community.slug} />;
}
