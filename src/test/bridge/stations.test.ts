import { describe, expect, it } from "vitest";
import { STATIONS } from "@/bridge/stations";

// The whole roster, in order: looks and seats depend on it. An exact list also keeps any other
// name (a real tool, place or partner) from slipping in.
const ROSTER = [
  ["captain", "Captain's chair", "command"],
  ["blog", "Blog writer", "science"],
  ["newsletter", "Newsletter", "science"],
  ["listings", "Listings", "operations"],
  ["social", "Social media", "operations"],
  ["pricing-north", "Pricing, north", "operations"],
  ["pricing-south", "Pricing, south", "operations"],
  ["daily-social", "Daily social", "operations"],
  ["seo-audit", "SEO audit", "science"],
  ["outreach", "Outreach", "science"],
  ["away-team", "Away team", "science"],
  ["ops-lead", "Ops lead", "command"],
  ["marketplace", "Marketplace", "operations"],
  ["orders", "Orders", "operations"],
  ["partners", "Partners", "operations"],
  ["data-sync", "Data sync", "operations"],
  ["revenue", "Revenue", "command"],
  ["customers", "Customer care", "science"],
  ["channels", "New channels", "science"],
  ["home-server", "Home server", "command"],
  ["ai-scout", "AI Scout", "science"],
  ["clips", "Video clips", "operations"],
  ["portrait", "Talking portrait", "science"],
  ["chat-bot", "Chat bot", "operations"],
  ["lookout", "Lookout", "operations"],
];

describe("stations", () => {
  it("has 25 stations with unique keys, two of them coming soon", () => {
    expect(STATIONS).toHaveLength(25);
    expect(new Set(STATIONS.map((s) => s.key)).size).toBe(25);
    expect(STATIONS.filter((s) => s.comingSoon)).toHaveLength(2);
  });

  it("keeps the neutral roster, in order", () => {
    expect(STATIONS.map((s) => [s.key, s.name, s.division])).toEqual(ROSTER);
  });
});
