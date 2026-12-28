import { useRouter } from "expo-router";
import { ProfileGate } from "@/screens/ProfileGate";

export default function Profiles() {
  const router = useRouter();
  return <ProfileGate onDone={() => router.dismissTo("/")} />;
}
