// How the Chicago House Vocals file names were found: on-device speech recognition with word times.
// Build: swiftc -O transcribe.swift -o transcribe -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker Info.plist
// Run:   ./transcribe <clip.wav> <words.json>   (one phrase per clip; the recogniser restarts after a pause)
// Never sends audio off the Mac:
// exits if on-device recognition is not available.
import Foundation
import Speech

let args = CommandLine.arguments
guard args.count >= 3 else { FileHandle.standardError.write("usage: transcribe <in.wav> <out.json>\n".data(using: .utf8)!); exit(2) }
guard let rec = SFSpeechRecognizer(locale: Locale(identifier: "en-US")), rec.isAvailable else { print("NO_RECOGNIZER"); exit(3) }
guard rec.supportsOnDeviceRecognition else { print("NO_ON_DEVICE"); exit(4) }
let status = SFSpeechRecognizer.authorizationStatus()
print("auth status", status.rawValue)
if status == .notDetermined {
  SFSpeechRecognizer.requestAuthorization { s in print("auth now", s.rawValue) }
}
let req = SFSpeechURLRecognitionRequest(url: URL(fileURLWithPath: args[1]))
req.requiresOnDeviceRecognition = true
req.shouldReportPartialResults = true
req.addsPunctuation = false
if args.count > 3, let ctx = try? String(contentsOfFile: args[3], encoding: .utf8) { req.contextualStrings = ctx.split(separator: "\n").map(String.init) }
var done = false
rec.recognitionTask(with: req) { result, error in
  if let e = error { print("ERROR", e.localizedDescription); done = true; return }
  guard let r = result else { return }
  guard r.isFinal else { return }
  let words = r.bestTranscription.segments.map { ["w": $0.substring, "t": $0.timestamp, "d": $0.duration, "c": Double($0.confidence)] as [String: Any] }
  try! JSONSerialization.data(withJSONObject: words, options: [.prettyPrinted]).write(to: URL(fileURLWithPath: args[2]))
  print("OK", words.count, "words")
  done = true
}
let deadline = Date().addingTimeInterval(150)
while !done && Date() < deadline { RunLoop.main.run(until: Date().addingTimeInterval(0.2)) }
if !done { print("TIMEOUT"); exit(5) }
