import Foundation
import AVFoundation
import UIKit
import Capacitor

@objc(DayBookWidgetPlugin)
public class DayBookWidgetPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DayBookWidgetPlugin"
    public let jsName = "DayBookWidget"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "updateWidgetData", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "consumePendingChecks", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveAiConfig", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "consumePendingCaptures", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "consumeSharedContent", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "consumeLaunchAction", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startVoiceRecording", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopVoiceRecording", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancelVoiceRecording", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shareBackupFile", returnType: CAPPluginReturnPromise),
    ]

    private var activeRecorder: AVAudioRecorder?
    private var activeAudioUrl: URL?
    private var recordingStartMs: Double = 0

    @objc func updateWidgetData(_ call: CAPPluginCall) {
        if let json = call.getString("json") {
            UserDefaults.standard.set(json, forKey: "veriday_widget_payload")
        }
        call.resolve()
    }

    @objc func saveAiConfig(_ call: CAPPluginCall) {
        if let json = call.getString("json") {
            UserDefaults.standard.set(json, forKey: "veriday_ai_config")
        }
        call.resolve()
    }

    @objc func consumePendingChecks(_ call: CAPPluginCall) {
        call.resolve(["checks": []])
    }

    @objc func consumePendingCaptures(_ call: CAPPluginCall) {
        call.resolve(["captures": []])
    }

    @objc func consumeSharedContent(_ call: CAPPluginCall) {
        call.resolve(["shared": NSNull()])
    }

    @objc func consumeLaunchAction(_ call: CAPPluginCall) {
        call.resolve([:])
    }

    @objc func startVoiceRecording(_ call: CAPPluginCall) {
        let session = AVAudioSession.sharedInstance()
        session.requestRecordPermission { [weak self] granted in
            DispatchQueue.main.async {
                guard let self = self else { return }
                if !granted {
                    call.reject("未授予麦克风权限，请在 iPhone「设置 → 派序」中允许访问麦克风")
                    return
                }
                self.beginRecordingInternal(call)
            }
        }
    }

    private func beginRecordingInternal(_ call: CAPPluginCall) {
        releaseRecorder(deleteFile: true)
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(
                .playAndRecord,
                mode: .default,
                options: [.defaultToSpeaker, .allowBluetooth]
            )
            try session.setActive(true)

            let dir = FileManager.default.temporaryDirectory.appendingPathComponent("veriday_voice", isDirectory: true)
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let fileName = "voice-\(Int(Date().timeIntervalSince1970 * 1000)).m4a"
            let url = dir.appendingPathComponent(fileName)

            let settings: [String: Any] = [
                AVFormatIDKey: Int(kAudioFormatMPEG4AAC),
                AVSampleRateKey: 16000,
                AVNumberOfChannelsKey: 1,
                AVEncoderBitRateKey: 64000,
                AVEncoderAudioQualityKey: AVAudioQuality.medium.rawValue,
            ]

            let recorder = try AVAudioRecorder(url: url, settings: settings)
            recorder.prepareToRecord()
            guard recorder.record() else {
                releaseRecorder(deleteFile: true)
                call.reject("无法启动 iOS 录音，请重试")
                return
            }

            activeRecorder = recorder
            activeAudioUrl = url
            recordingStartMs = Date().timeIntervalSince1970 * 1000
            call.resolve(["ok": true])
        } catch {
            releaseRecorder(deleteFile: true)
            call.reject("启动录音失败：\(error.localizedDescription)")
        }
    }

    @objc func stopVoiceRecording(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            guard let recorder = self.activeRecorder, let url = self.activeAudioUrl else {
                call.reject("当前未在录音")
                return
            }
            let durationMs = max(0, Int(Date().timeIntervalSince1970 * 1000 - self.recordingStartMs))
            recorder.stop()
            self.activeRecorder = nil
            self.activeAudioUrl = nil
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)

            do {
                let data = try Data(contentsOf: url)
                try? FileManager.default.removeItem(at: url)
                if data.isEmpty {
                    call.reject("录音时间过短，请重试")
                    return
                }
                call.resolve([
                    "audioBase64": data.base64EncodedString(),
                    "mimeType": "audio/mp4",
                    "filename": url.lastPathComponent,
                    "durationMs": durationMs,
                ])
            } catch {
                try? FileManager.default.removeItem(at: url)
                call.reject("读取录音文件失败：\(error.localizedDescription)")
            }
        }
    }

    @objc func cancelVoiceRecording(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            self?.releaseRecorder(deleteFile: true)
            call.resolve()
        }
    }

    private func releaseRecorder(deleteFile: Bool) {
        if let rec = activeRecorder {
            if rec.isRecording {
                rec.stop()
            }
            activeRecorder = nil
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
        if deleteFile, let url = activeAudioUrl {
            try? FileManager.default.removeItem(at: url)
            activeAudioUrl = nil
        }
    }

    @objc func shareBackupFile(_ call: CAPPluginCall) {
        let rawName = call.getString("filename") ?? "veriday-backup.json"
        guard let content = call.getString("content"), !content.isEmpty else {
            call.reject("备份内容为空")
            return
        }
        let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-")
        var safeName = String(rawName.unicodeScalars.map { allowed.contains($0) ? Character($0) : "_" })
        if !safeName.hasSuffix(".json") {
            safeName += ".json"
        }

        do {
            let dir = FileManager.default.temporaryDirectory.appendingPathComponent("veriday_backups", isDirectory: true)
            if FileManager.default.fileExists(atPath: dir.path) {
                if let old = try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil) {
                    for f in old {
                        try? FileManager.default.removeItem(at: f)
                    }
                }
            } else {
                try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            }
            let fileUrl = dir.appendingPathComponent(safeName)
            try content.write(to: fileUrl, atomically: true, encoding: .utf8)

            DispatchQueue.main.async { [weak self] in
                guard let hostVC = self?.bridge?.viewController else {
                    call.reject("无法弹出系统分享窗口")
                    return
                }
                let activityVC = UIActivityViewController(activityItems: [fileUrl], applicationActivities: nil)
                if let popover = activityVC.popoverPresentationController {
                    popover.sourceView = hostVC.view
                    popover.sourceRect = CGRect(
                        x: hostVC.view.bounds.midX,
                        y: hostVC.view.bounds.midY,
                        width: 1,
                        height: 1
                    )
                    popover.permittedArrowDirections = []
                }
                hostVC.present(activityVC, animated: true) {
                    call.resolve([
                        "ok": true,
                        "path": fileUrl.path,
                    ])
                }
            }
        } catch {
            call.reject("导出备份文件失败：\(error.localizedDescription)")
        }
    }
}
