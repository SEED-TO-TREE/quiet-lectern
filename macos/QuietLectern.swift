// Quiet Lectern.app: the reading desk in a window of its own.
// It starts the local server when it is not answering, shows the page, and speaks for it in Notification Center.
// Built by `npm run app:install -- --yes` with the Swift compiler that comes with Xcode's command line tools.
//
//   lectern                                   open the window
//   lectern --notify <title> <subtitle> <body> [bookId]    post one notification as Quiet Lectern, then exit
import AppKit
import WebKit
import UserNotifications
import Speech
import AVFoundation

struct Config: Decodable { var dir: String; var node: String; var port: Int; var zoom: Double? }

// The config written at install time, unless the environment says otherwise: LECTERN_PORT shows another shelf
// (the demo shelf, without starting a server of its own), LECTERN_ZOOM sets the page zoom (1.1 = 110%).
func loadConfig() -> Config {
  var c = Config(dir: "", node: "/usr/bin/env", port: 5174, zoom: nil)
  if let url = Bundle.main.url(forResource: "config", withExtension: "json"), let data = try? Data(contentsOf: url), let read = try? JSONDecoder().decode(Config.self, from: data) { c = read }
  let env = ProcessInfo.processInfo.environment
  if let p = env["LECTERN_PORT"].flatMap({ Int($0) }) { c.port = p; c.dir = "" }
  if let z = env["LECTERN_ZOOM"].flatMap({ Double($0) }) { c.zoom = z }
  return c
}
let config = loadConfig()
let home = URL(string: "http://127.0.0.1:\(config.port)/")!

// ---------- one notification, then out ----------
let args = CommandLine.arguments
if args.count >= 3, args[1] == "--notify" {
  let center = UNUserNotificationCenter.current(), done = DispatchSemaphore(value: 0)
  var code: Int32 = 0
  center.requestAuthorization(options: [.alert, .sound]) { granted, _ in
    guard granted else { code = 3; done.signal(); return }          // the caller falls back to another way of telling
    let c = UNMutableNotificationContent()
    c.title = args[2]; if args.count > 3 { c.subtitle = args[3] }; if args.count > 4 { c.body = args[4] }
    if args.count > 5 { c.userInfo = ["book": args[5]]; c.threadIdentifier = args[5] }
    c.sound = UNNotificationSound(named: UNNotificationSoundName("Glass.aiff"))
    center.add(UNNotificationRequest(identifier: UUID().uuidString, content: c, trigger: nil)) { err in if err != nil { code = 4 }; done.signal() }
  }
  if done.wait(timeout: .now() + 20) == .timedOut { code = 5 }       // the permission question was left unanswered
  exit(code)
}

// what macOS currently allows this app, for troubleshooting: lectern --notify-check
if args.count >= 2, args[1] == "--notify-check" {
  let center = UNUserNotificationCenter.current(), done = DispatchSemaphore(value: 0)
  center.getNotificationSettings { s in
    print("status=\(s.authorizationStatus.rawValue) (0 not asked, 1 denied, 2 allowed) alert=\(s.alertSetting.rawValue)")
    center.requestAuthorization(options: [.alert, .sound]) { granted, err in print("granted=\(granted) error=\(err?.localizedDescription ?? "none")"); done.signal() }
  }
  _ = done.wait(timeout: .now() + 15); exit(0)
}

// ---------- the window ----------
func serverAnswers() -> Bool {
  var req = URLRequest(url: home.appendingPathComponent("api/state")); req.timeoutInterval = 1
  let sem = DispatchSemaphore(value: 0); var ok = false
  URLSession.shared.dataTask(with: req) { _, res, _ in ok = (res as? HTTPURLResponse)?.statusCode == 200; sem.signal() }.resume()
  _ = sem.wait(timeout: .now() + 1.5); return ok
}
func startServer() {
  guard !config.dir.isEmpty else { return }
  let dataDir = URL(fileURLWithPath: config.dir).appendingPathComponent("data")
  try? FileManager.default.createDirectory(at: dataDir, withIntermediateDirectories: true)
  let logURL = dataDir.appendingPathComponent("server.log")
  if !FileManager.default.fileExists(atPath: logURL.path) { FileManager.default.createFile(atPath: logURL.path, contents: nil) }
  let p = Process()
  p.executableURL = URL(fileURLWithPath: config.node); p.arguments = ["server.js"]; p.currentDirectoryURL = URL(fileURLWithPath: config.dir)
  var env = ProcessInfo.processInfo.environment; env["PORT"] = String(config.port); p.environment = env
  if let log = try? FileHandle(forWritingTo: logURL) { log.seekToEndOfFile(); p.standardOutput = log; p.standardError = log }
  p.standardInput = FileHandle.nullDevice
  try? p.run()                                 // it keeps running after the window closes, so terminal sessions still land on the shelf
}

// ---------- dictation: speech to text on this Mac only ----------
// The page asks for it (the microphone button in the reply box); the words come back as they are heard.
// requiresOnDeviceRecognition is set, so audio never leaves the Mac; if the language has no on-device model, it refuses.
final class Dictation {
  var engine = AVAudioEngine()
  var recognizer: SFSpeechRecognizer?
  var request: SFSpeechAudioBufferRecognitionRequest?
  var task: SFSpeechRecognitionTask?
  var running = false, asked = false          // asked: the reader pressed stop, so whatever ends after that is only the ending
  var lastLevel = Date.distantPast, segmentAt = Date(), quick = 0
  var cancelled = false                       // stop was asked before listening had begun (a short press)
  // The recognizer starts its text over after a pause without saying so. What it had is kept here and the new words go after it.
  var kept = "", last = "", lastFirst = 0.0
  func heard(_ t: SFTranscription) -> String {
    let now = t.formattedString, first = t.segments.first?.timestamp ?? 0
    let shared = now.commonPrefix(with: last).count
    let restarted = !last.isEmpty && ((first > lastFirst + 1.0) || (now.count < last.count / 2 && shared < min(2, last.count)))
    if restarted { kept = kept.isEmpty ? last : kept + " " + last; note("the recognizer began again after a pause: kept \(kept.count) chars") }
    last = now; lastFirst = first
    return kept.isEmpty ? now : (now.isEmpty ? kept : kept + " " + now)
  }
  var tell: ([String: Any]) -> Void = { _ in }

  // what happened, with times, in data/dictation.log: no audio and no words, only events
  func note(_ what: String) {
    let line = "\(ISO8601DateFormatter().string(from: Date())) \(what)\n"
    let url = URL(fileURLWithPath: config.dir).appendingPathComponent("data/dictation.log")
    if let h = try? FileHandle(forWritingTo: url) { h.seekToEndOfFile(); h.write(Data(line.utf8)); try? h.close() } else { try? Data(line.utf8).write(to: url) }
  }

  func start(lang: String?) {
    note("start asked (running=\(running))")
    if running { return }
    cancelled = false
    if SFSpeechRecognizer.authorizationStatus() == .authorized && AVCaptureDevice.authorizationStatus(for: .audio) == .authorized { begin(lang: lang); return }
    SFSpeechRecognizer.requestAuthorization { status in
      DispatchQueue.main.async {
        guard status == .authorized else { self.note("speech not authorized \(status.rawValue)"); self.tell(["state": "error", "error": "Speech recognition is not allowed for Quiet Lectern. Allow it in System Settings > Privacy & Security > Speech Recognition."]); return }
        AVCaptureDevice.requestAccess(for: .audio) { ok in
          DispatchQueue.main.async {
            guard ok else { self.note("microphone not allowed"); self.tell(["state": "error", "error": "The microphone is not allowed for Quiet Lectern. Allow it in System Settings > Privacy & Security > Microphone."]); return }
            self.begin(lang: lang)
          }
        }
      }
    }
  }
  private func begin(lang: String?) {
    if running { return }
    if cancelled { note("released before listening began"); tell(["state": "off"]); return }
    let t0 = Date()
    let wanted = [lang, Locale.preferredLanguages.first, "en-US"].compactMap { $0 }
    var chosen: SFSpeechRecognizer? = recognizer.flatMap { r in wanted.first.map { Locale(identifier: $0).identifier == r.locale.identifier } == true && r.isAvailable ? r : nil }
    if chosen == nil {
    for id in wanted { if let r = SFSpeechRecognizer(locale: Locale(identifier: id)), r.isAvailable, r.supportsOnDeviceRecognition { chosen = r; break } }
    }
    guard let rec = chosen else {
      note("no on-device recognizer for \(wanted)")
      tell(["state": "error", "error": "Dictation on this Mac is not ready for \(wanted.first ?? "this language"). Turn on System Settings > Keyboard > Dictation once so the language is downloaded."]); return
    }
    recognizer = rec
    engine = AVAudioEngine()                    // a fresh engine each time: a reused one can hand over silence after the input device changed
    let input = engine.inputNode, format = input.inputFormat(forBus: 0)
    guard format.sampleRate > 0 else { note("no microphone"); tell(["state": "error", "error": "No microphone was found."]); return }
    // format nil: take the microphone's own format, whatever it is. The tap feeds whichever request is current.
    input.installTap(onBus: 0, bufferSize: 4096, format: nil) { [weak self] buffer, _ in
      guard let self = self else { return }
      self.request?.append(buffer)
      guard let ch = buffer.floatChannelData, buffer.frameLength > 0 else { return }
      let now = Date(); if now.timeIntervalSince(self.lastLevel) < 0.12 { return }; self.lastLevel = now
      var peak: Float = 0; let n = Int(buffer.frameLength); for i in stride(from: 0, to: n, by: 4) { let v = abs(ch[0][i]); if v > peak { peak = v } }
      DispatchQueue.main.async { if self.running { self.tell(["state": "on", "level": Double(min(1, peak * 4))]) } }
    }
    engine.prepare()
    do { try engine.start() } catch { input.removeTap(onBus: 0); note("engine failed: \(error.localizedDescription)"); tell(["state": "error", "error": "The microphone could not be started: \(error.localizedDescription)"]); return }
    running = true; asked = false; quick = 0; kept = ""; last = ""; lastFirst = 0
    note("listening after \(Int(Date().timeIntervalSince(t0) * 1000)) ms \(rec.locale.identifier) \(Int(format.sampleRate)) Hz \(format.channelCount) ch")
    tell(["state": "on", "lang": rec.locale.identifier])
    listen()
  }
  // one stretch of speech. The recognizer ends a stretch by itself after a pause; the microphone stays on and the next stretch begins,
  // so dictation runs until the reader turns it off.
  private func listen() {
    guard running, let rec = recognizer else { return }
    let req = SFSpeechAudioBufferRecognitionRequest()
    req.shouldReportPartialResults = true; req.requiresOnDeviceRecognition = true; req.addsPunctuation = true
    request = req; segmentAt = Date()
    task = rec.recognitionTask(with: req) { [weak self] result, error in
      DispatchQueue.main.async {
        guard let self = self, self.request === req else { return }          // an older stretch speaking late
        if let r = result { self.tell(["state": "on", "text": self.heard(r.bestTranscription), "final": r.isFinal]) }
        let e = error as NSError?
        guard e != nil || (result?.isFinal ?? false) else { return }
        let lasted = Date().timeIntervalSince(self.segmentAt)
        self.note("stretch ended after \(String(format: "%.1f", lasted)) s: \(e.map { "\($0.domain) \($0.code) \($0.localizedDescription)" } ?? "final") heard=\(result?.bestTranscription.formattedString.count ?? 0) chars asked=\(self.asked)")
        if self.asked { self.finish(); return }
        self.quick = lasted < 1 ? self.quick + 1 : 0
        if self.quick >= 3 {
          self.tell(["state": "error", "error": "Dictation keeps stopping: \(e?.localizedDescription ?? "no reason given") (\(e?.domain ?? "") \(e?.code ?? 0))"]); self.finish(); return
        }
        self.tell(["state": "on", "text": "", "final": true]); self.kept = ""; self.last = ""; self.lastFirst = 0              // keep what was heard, then carry on
        self.listen()
      }
    }
  }
  func stop() { note("stop asked (running=\(running))"); guard running else { cancelled = true; return }; asked = true; engine.stop(); engine.inputNode.removeTap(onBus: 0); request?.endAudio()
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { if self.running && self.asked { self.finish() } } }     // what was heard last still arrives; if nothing does, end anyway
  private func finish() {
    if engine.isRunning { engine.stop(); engine.inputNode.removeTap(onBus: 0) }
    task?.cancel(); task = nil; request = nil
    if running { running = false; note("off"); tell(["state": "off"]) }
  }
}

// ---------- the app's own line to the server: notices arrive here and are posted as Quiet Lectern ----------
final class Notices: NSObject, URLSessionDataDelegate {
  var buffer = Data(); var session: URLSession?; var granted = false
  func connect() {
    session?.invalidateAndCancel(); buffer.removeAll()
    let conf = URLSessionConfiguration.ephemeral; conf.timeoutIntervalForRequest = 120; conf.timeoutIntervalForResource = 60 * 60 * 24 * 365
    let s = URLSession(configuration: conf, delegate: self, delegateQueue: .main); session = s
    s.dataTask(with: URL(string: "\(home.absoluteString)events?app=1&notify=\(granted ? 1 : 0)")!).resume()
  }
  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    buffer.append(data)
    while let cut = buffer.range(of: Data("\n\n".utf8)) {
      let block = String(decoding: buffer.subdata(in: buffer.startIndex..<cut.lowerBound), as: UTF8.self); buffer.removeSubrange(buffer.startIndex..<cut.upperBound)
      var event = "", body = ""
      for line in block.split(separator: "\n") { if line.hasPrefix("event: ") { event = String(line.dropFirst(7)) } else if line.hasPrefix("data: ") { body = String(line.dropFirst(6)) } }
      guard event == "notice", let d = try? JSONSerialization.jsonObject(with: Data(body.utf8)) as? [String: Any] else { continue }
      let c = UNMutableNotificationContent()
      c.title = d["title"] as? String ?? "Quiet Lectern"; c.subtitle = d["subtitle"] as? String ?? ""; c.body = d["body"] as? String ?? ""
      if let book = d["book"] as? String, !book.isEmpty { c.userInfo = ["book": book]; c.threadIdentifier = book }
      c.sound = UNNotificationSound(named: UNNotificationSoundName("Glass.aiff"))
      UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: UUID().uuidString, content: c, trigger: nil), withCompletionHandler: nil)
    }
  }
  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    guard session === self.session else { return }
    DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.connect() }       // the server restarted or was not up yet
  }
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, UNUserNotificationCenterDelegate {
  var window: NSWindow!
  var web: WKWebView!
  var titleWatch: NSKeyValueObservation?
  var tries = 0
  let dictation = Dictation()
  let notices = Notices()

  func applicationDidFinishLaunching(_ note: Notification) {
    buildMenu(); watchKeys()
    let conf = WKWebViewConfiguration()
    conf.userContentController.add(self, name: "lectern")
    // the page tells the window its paper colour, so the title bar belongs to the page
    let report = """
    (function(){ function tell(){ try { webkit.messageHandlers.lectern.postMessage({ bg: getComputedStyle(document.body).backgroundColor }); } catch (e) {} }
      addEventListener('DOMContentLoaded', function(){ tell(); new MutationObserver(tell).observe(document.documentElement, { attributes: true }); new MutationObserver(tell).observe(document.body, { attributes: true }); });
      addEventListener('load', tell); })();
    """
    conf.userContentController.addUserScript(WKUserScript(source: report, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    web = WKWebView(frame: .zero, configuration: conf)
    web.navigationDelegate = self; web.uiDelegate = self; web.allowsMagnification = true
    if let z = config.zoom, z > 0 { web.pageZoom = z }
    dictation.tell = { [weak self] info in
      guard let data = try? JSONSerialization.data(withJSONObject: [info]), let arr = String(data: data, encoding: .utf8) else { return }
      self?.web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('lectern-mic', { detail: \(arr)[0] }))", completionHandler: nil)
    }
    web.setValue(false, forKey: "drawsBackground")

    window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1440, height: 900), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
    window.title = "Quiet Lectern"; window.titleVisibility = .hidden; window.titlebarAppearsTransparent = true
    window.backgroundColor = NSColor(red: 0.055, green: 0.043, blue: 0.031, alpha: 1)
    window.minSize = NSSize(width: 720, height: 520); window.isReleasedWhenClosed = false
    window.contentView = web; window.center(); window.setFrameAutosaveName("Quiet LecternMain")
    window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true)

    titleWatch = web.observe(\.title, options: [.new]) { _, change in      // "(3) Quiet Lectern": unread chapters become the Dock badge
      let t = (change.newValue ?? nil) ?? ""
      var badge: String? = nil
      if t.hasPrefix("("), let end = t.firstIndex(of: ")") { let n = String(t[t.index(after: t.startIndex)..<end]); if Int(n) != nil { badge = n } }
      NSApp.dockTile.badgeLabel = badge
    }
    let center = UNUserNotificationCenter.current(); center.delegate = self
    // the answer decides who tells: allowed, the server hands notices to this app; not allowed, it uses the system script
    center.requestAuthorization(options: [.alert, .sound]) { _, _ in self.checkNotify() }

    DispatchQueue.global().async {
      if !serverAnswers() { startServer() }
      DispatchQueue.main.async { self.web.load(URLRequest(url: home)) }
    }
  }
  // Ask macOS again each time the app comes forward: the reader may have just switched notifications on in System Settings.
  func checkNotify() {
    UNUserNotificationCenter.current().getNotificationSettings { s in
      let ok = s.authorizationStatus == .authorized || s.authorizationStatus == .provisional
      DispatchQueue.main.async {
        if ok != self.notices.granted || self.notices.session == nil { self.notices.granted = ok; self.notices.connect() }
        self.web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('lectern-notify', { detail: \(ok) }))", completionHandler: nil)
      }
    }
  }
  func applicationDidBecomeActive(_ note: Notification) { if web != nil { checkNotify() } }
  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
  // Quitting lets go of the camera first (and stops listening), then quits. The server keeps running for terminal sessions.
  func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
    dictation.stop()
    var replied = false
    let finish = { if !replied { replied = true; NSApp.reply(toApplicationShouldTerminate: true) } }
    web.evaluateJavaScript("window.lecternBye && window.lecternBye(); true") { _, _ in DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { finish() } }
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { finish() }      // never hang on a page that does not answer
    return .terminateLater
  }
  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool { show(); return true }
  func show() { window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true) }

  // the server may need a moment to come up
  func retry() { tries += 1; guard tries < 80 else { return }; DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { self.web.load(URLRequest(url: home)) } }
  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { retry() }
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { tries = 0 }

  // only the desk itself lives in this window; every other address goes to the browser
  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    guard let url = action.request.url else { decisionHandler(.cancel); return }
    let ours = url.host == home.host && url.port == home.port
    if ours || url.scheme == "about" || url.scheme == "blob" || url.scheme == "data" { decisionHandler(.allow); return }
    if action.targetFrame?.isMainFrame ?? true, url.scheme == "http" || url.scheme == "https" || url.scheme == "mailto" { NSWorkspace.shared.open(url) }
    decisionHandler(.cancel)
  }
  func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    if let url = action.request.url {
      if url.host == home.host && url.port == home.port { webView.load(action.request) } else if url.scheme == "http" || url.scheme == "https" { NSWorkspace.shared.open(url) }
    }
    return nil
  }
  // the camera preview in the Signals panel: macOS asks once for the app, the page does not ask again
  func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
    decisionHandler(origin.host == home.host && origin.port == (home.port ?? 0) && type == .camera ? .grant : .deny)
  }
  func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
    let a = NSAlert(); a.messageText = message; a.runModal(); completionHandler()
  }
  func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
    let a = NSAlert(); a.messageText = message; a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel"); completionHandler(a.runModal() == .alertFirstButtonReturn)
  }
  func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
    let p = NSOpenPanel(); p.allowsMultipleSelection = parameters.allowsMultipleSelection; p.canChooseDirectories = false
    p.begin { r in completionHandler(r == .OK ? p.urls : nil) }
  }
  func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
    guard let d = message.body as? [String: Any] else { return }
    if d["notifyStatus"] != nil { checkNotify(); return }            // the page asks whether macOS lets Quiet Lectern notify
    if d["notifySettings"] != nil {                                  // the Alerts button, when it does not: open the setting itself
      if let u = URL(string: "x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=dev.lectern.app") { NSWorkspace.shared.open(u) }
      return
    }
    if let mic = d["mic"] as? String {                      // the reply box's microphone button
      if mic == "start" { dictation.start(lang: d["lang"] as? String) } else { dictation.stop() }
      return
    }
    guard let bg = d["bg"] as? String else { return }
    let nums = bg.split(whereSeparator: { !"0123456789.".contains($0) }).compactMap { Double($0) }
    guard nums.count >= 3 else { return }
    if nums.count >= 4 && nums[3] == 0 { return }
    window.backgroundColor = NSColor(red: nums[0] / 255, green: nums[1] / 255, blue: nums[2] / 255, alpha: 1)
    let dark = (0.299 * nums[0] + 0.587 * nums[1] + 0.114 * nums[2]) < 140
    window.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
  }

  // a notification that arrives while the window is in front is still shown; a click brings the window and the book
  func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) { done([.banner, .sound]) }
  func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
    let book = response.notification.request.content.userInfo["book"] as? String
    DispatchQueue.main.async {
      self.show()
      if let book = book, let data = try? JSONSerialization.data(withJSONObject: [book]), let arr = String(data: data, encoding: .utf8) {
        self.web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('lectern-open', { detail: \(arr)[0] }))", completionHandler: nil)
      }
      done()
    }
  }

  @objc func reload(_ s: Any?) { web.reload() }
  @objc func dictate(_ s: Any?) { mic(dictation.running ? "stop" : "start") }           // from the menu: on, then off
  func mic(_ want: String) { dictation.note("mic \(want)"); web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('lectern-mic-toggle', { detail: { want: '\(want)' } }))", completionHandler: nil) }
  // Cmd+D like the Claude Code extension: hold it and speak, let go and it stops. A short press leaves it on until the next press.
  var micDownAt: Date? = nil, micHeld = false
  func watchKeys() {
    NSEvent.addLocalMonitorForEvents(matching: [.keyDown, .keyUp, .flagsChanged]) { [weak self] e in
      guard let self = self else { return e }
      let cmdOnly = e.modifierFlags.intersection([.command, .shift, .option, .control]) == .command
      if e.type == .keyDown && e.keyCode == 2 && cmdOnly {
        if e.isARepeat { return nil }                                  // held down: one start, not a flutter of on and off
        if self.dictation.running && !self.micHeld { self.mic("stop"); self.micDownAt = nil; return nil }
        self.micDownAt = Date(); self.micHeld = true; self.mic("start"); return nil
      }
      let released = (e.type == .keyUp && e.keyCode == 2) || (e.type == .flagsChanged && !e.modifierFlags.contains(.command))
      if released, self.micHeld, let down = self.micDownAt {
        self.micHeld = false; self.micDownAt = nil
        if Date().timeIntervalSince(down) >= 0.4 { self.mic("stop") }   // it was held: letting go ends it. A short press stays on.
        return e.type == .keyUp ? nil : e
      }
      return e
    }
  }
  @objc func zoomIn(_ s: Any?) { web.pageZoom = min(web.pageZoom + 0.1, 2) }
  @objc func zoomOut(_ s: Any?) { web.pageZoom = max(web.pageZoom - 0.1, 0.6) }
  @objc func zoomReset(_ s: Any?) { web.pageZoom = 1 }
  @objc func inBrowser(_ s: Any?) { NSWorkspace.shared.open(home) }
  @objc func showWindow(_ s: Any?) { show() }

  func buildMenu() {
    let main = NSMenu()
    func add(_ title: String, _ items: [NSMenuItem]) { let m = NSMenu(title: title); items.forEach { m.addItem($0) }; let i = NSMenuItem(); i.submenu = m; main.addItem(i) }
    func item(_ t: String, _ a: Selector?, _ k: String = "", _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem { let i = NSMenuItem(title: t, action: a, keyEquivalent: k); i.keyEquivalentModifierMask = mods; return i }
    add("Quiet Lectern", [item("About Quiet Lectern", #selector(NSApplication.orderFrontStandardAboutPanel(_:))), .separator(),
      item("Hide Quiet Lectern", #selector(NSApplication.hide(_:)), "h"), item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]), .separator(),
      item("Quit Quiet Lectern", #selector(NSApplication.terminate(_:)), "q")])
    add("Edit", [item("Undo", Selector(("undo:")), "z"), item("Redo", Selector(("redo:")), "z", [.command, .shift]), .separator(),
      item("Cut", #selector(NSText.cut(_:)), "x"), item("Copy", #selector(NSText.copy(_:)), "c"), item("Paste", #selector(NSText.paste(_:)), "v"), item("Select All", #selector(NSText.selectAll(_:)), "a"), .separator(), item("Dictate", #selector(dictate(_:)), "d")])
    add("View", [item("Reload", #selector(reload(_:)), "r"), .separator(), item("Actual Size", #selector(zoomReset(_:)), "0"), item("Zoom In", #selector(zoomIn(_:)), "+"), item("Zoom Out", #selector(zoomOut(_:)), "-"), .separator(),
      item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]), item("Open in Browser", #selector(inBrowser(_:)))])
    add("Window", [item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"), item("Close", #selector(NSWindow.performClose(_:)), "w"), .separator(), item("Quiet Lectern", #selector(showWindow(_:)), "1")])
    NSApp.mainMenu = main
  }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
