// Freelancer profiles API (round 3, change 12). Contact happens only through DMs; no contact details are stored here.
import { api } from "./client";
import type { IdentityMode } from "./types";

export type RateType = "hour" | "project";
export type Availability = "available" | "busy";
export type Experience = "student" | "beginner" | "intermediate" | "experienced";

export interface FreelancerPerson { handle: string; name: string; isAnonymous: boolean; isMine: boolean; college: string | null }

export interface FreelancerProfile {
  id: string;
  headline: string;
  bio: string | null;
  skills: string[];
  categories: { slug: string; name: string }[];
  rate: { type: RateType; min: number | null; max: number | null; currency: "INR" };
  availability: Availability;
  experience: Experience;
  portfolioLinks: string[];
  identityMode: IdentityMode;
  person: FreelancerPerson;
  city: string | null;
  isPublished: boolean;
  status: "published" | "hidden" | "removed";
  removedReason: string | null;
  viewer: { isOwner: boolean; canMessage: boolean; canInvite: boolean };
  lastActivityAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface FreelancerInput {
  headline: string;
  bio?: string | null;
  skills: string[];
  categories: string[];
  rateType: RateType;
  rateMin?: number | null;
  rateMax?: number | null;
  availability: Availability;
  experience: Experience;
  portfolioLinks: string[];
  identityMode: IdentityMode;
  isPublished: boolean;
}

export interface FreelancerPage { profiles: FreelancerProfile[]; hasMore: boolean; nextOffset: number | null }
export interface FreelancerFilters { q?: string; skill?: string; category?: string; rateMin?: string; rateMax?: string; availability?: string; myCollege?: string; sort?: string }

export const freelancersApi = {
  list: (filters: FreelancerFilters, offset = 0) => api<FreelancerPage>("/freelancers", { query: { ...filters, offset, limit: 20 } }),
  get: (id: string) => api<{ profile: FreelancerProfile }>(`/freelancers/${id}`),
  mine: () => api<{ profile: FreelancerProfile | null; defaultIdentityMode: IdentityMode; alias: string }>("/freelancers/me"),
  save: (input: FreelancerInput) => api<{ profile: FreelancerProfile }>("/freelancers/me", { method: "PUT", body: input }),
  remove: () => api<{ ok: boolean }>("/freelancers/me", { method: "DELETE" }),
  skills: (q: string) => api<{ skills: string[] }>("/freelancers/skills", { query: { q } }),
  invite: (id: string, taskId: string, mode?: IdentityMode) =>
    api<{ conversationId: string; existing: boolean }>(`/freelancers/${id}/invite`, { body: { taskId, mode } }),
  report: (id: string, reason: string) => api("/reports/community", { body: { targetType: "freelancer", targetId: id, reason } }),
};

/** "₹500–₹3,000 / project" style label (empty bounds read as open-ended). */
export function formatRate(rate: FreelancerProfile["rate"], perHour: string, perProject: string, open: string): string {
  const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
  const unit = rate.type === "hour" ? perHour : perProject;
  if (rate.min == null && rate.max == null) return open;
  if (rate.min != null && rate.max != null) return rate.min === rate.max ? `${inr(rate.min)} ${unit}` : `${inr(rate.min)}–${inr(rate.max)} ${unit}`;
  return rate.min != null ? `${inr(rate.min)}+ ${unit}` : `≤ ${inr(rate.max as number)} ${unit}`;
}
