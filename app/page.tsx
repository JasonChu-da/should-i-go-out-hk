import Crossing from "@/components/crossing/Crossing";
import { hongKongWeatherPeriod } from "@/lib/weather-scene/hong-kong-period";

export const dynamic = "force-dynamic";

export default function Home() {
  const period = hongKongWeatherPeriod(new Date().toISOString()) ?? "day";
  return <Crossing period={period} />;
}
