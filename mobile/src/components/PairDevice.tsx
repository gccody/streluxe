import { CameraView, useCameraPermissions } from "expo-camera";
import { useRef, useState } from "react";
import { Modal, ScrollView, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { accountRequest, viewer } from "#web/core/account";
import { session } from "@/core/session";
import { pairingCode } from "@/core/pair";
import { withDeadline } from "@/core/deadline";
import { Button, T } from "./ui";
import { color } from "@/theme";

export function PairDevice() {
  const [permission, ask] = useCameraPermissions();
  const [open, setOpen] = useState(false);
  const [camera, setCamera] = useState(false);
  const [input, setInput] = useState("");
  const [review, setReview] = useState<{code: string; device: string}>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const server = session()?.server ?? "";
  if (!viewer || (viewer.kids && !viewer.adult)) return null;

  function reset() {
    setCamera(false); setReview(undefined); setMessage(""); setInput("");
  }
  async function submit(raw: string, scanned: boolean, approve = false) {
    if (locked.current) return;
    setCamera(false);
    const code = pairingCode(raw, server, scanned);
    if (!code) return setMessage("Use a sign-in code from " + server + ".");
    locked.current = true;
    setBusy(true);
    setMessage("");
    try {
      const result = await withDeadline(signal =>
        accountRequest<{device: string}>(approve ? "pair-approve" : "pair-info", {code}, signal));
      if (approve) {
        reset();
        setMessage("Approved. Sign-in will finish on the other screen.");
      } else setReview({code, device: result.device});
    } catch (err) {
      setReview(undefined);
      setMessage(err instanceof Error ? err.message : "Couldn’t reach the site. Try again.");
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  function close() {
    if (locked.current) return;
    reset(); setOpen(false);
  }
  return <View style={{marginVertical: 12}}>
    <Button label="Sign in a TV or browser" onPress={() => setOpen(true)} />
    <Modal visible={open} animationType="slide" onRequestClose={close}>
      <SafeAreaView style={{flex: 1, backgroundColor: color.black}}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{padding: 24, gap: 20}}>
          <T kind="title">{review ? "Approve sign-in?" : "Sign in a TV or browser"}</T>
          <T>{viewer.name} · {server}</T>
          {review ? <>
            <T kind="heading">{review.device} · {review.code.slice(0,5)} {review.code.slice(5)}</T>
            <T>Only approve if this code is on a screen you control. This gives that device access to your account.</T>
            <Button kind="primary" label="Approve sign-in" busy={busy} onPress={() => submit(review.code, false, true)} />
          </> : camera ? <>
            <CameraView style={{width:"100%",aspectRatio:1}} facing="back" barcodeScannerSettings={{barcodeTypes:["qr"]}}
              onMountError={() => { setCamera(false); setMessage("Camera unavailable. Enter the code instead."); }}
              onBarcodeScanned={({data}) => void submit(data, true)} />
            <Button label="Enter code instead" onPress={() => setCamera(false)} />
          </> : <>
            <Button kind="primary" label="Scan QR code" disabled={busy} onPress={async () => {
              if (permission?.granted || (await ask()).granted) { setMessage(""); setCamera(true); }
              else setMessage("Camera access is off. Enter the code instead.");
            }}/>
            <T>Or enter the ten characters shown beside the QR code.</T>
            <TextInput accessibilityLabel="Device code" autoCorrect={false} autoCapitalize="characters" maxLength={11}
              value={input} onChangeText={setInput} style={{color:color.white,fontSize:24,padding:14,backgroundColor:"#222",borderRadius:12}}/>
            <Button label="Check code" busy={busy} onPress={() => submit(input, false)} />
          </>}
          {!!message && <T accessibilityRole="alert">{message}</T>}
          <Button label={review ? "Cancel" : "Close"} disabled={busy} onPress={close}/>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  </View>;
}
