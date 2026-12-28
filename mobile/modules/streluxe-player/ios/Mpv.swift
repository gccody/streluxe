import Foundation
import Libmpv

/// What mpv says. Always delivered on the main thread.
enum MpvEvent {
  /// The first picture is there, or playback goes on after a seek.
  case restarted
  /// `entry` is what `load` returned.
  case failed(entry: Int64)
  case started(entry: Int64)
  case flag(String, Bool)
  case number(String, Int)
  case tracks(String)
}

/// One mpv, the thread that listens to it, and the one that asks it things. mpv answers when it gets round
/// to it, and a decoder that hangs keeps it from answering at all. That may stop the film, but never the
/// app: nothing here makes the main thread wait.
final class Mpv {
  let handle: OpaquePointer
  var onEvent: ((MpvEvent) -> Void)?
  private(set) var lastError = ""
  private let events = DispatchQueue(label: "streluxe.player.events", qos: .userInitiated)
  private let desk = DispatchQueue(label: "streluxe.player.desk", qos: .userInitiated)
  private var closed = false

  init?(options: [(String, String)]) {
    guard let handle = mpv_create() else { return nil }
    self.handle = handle
    for (name, value) in options {
      let result = mpv_set_option_string(handle, name, value)
      if result < 0 { NSLog("[StreluxePlayer] mpv has no option %@=%@", name, value) }
    }
    guard mpv_initialize(handle) >= 0 else {
      mpv_terminate_destroy(handle)
      return nil
    }
    mpv_request_log_messages(handle, "error")
    for name in ["pause", "paused-for-cache", "seeking", "eof-reached"] {
      mpv_observe_property(handle, 0, name, MPV_FORMAT_FLAG)
    }
    for name in ["dwidth", "dheight"] { mpv_observe_property(handle, 0, name, MPV_FORMAT_INT64) }
    mpv_observe_property(handle, 0, "track-list", MPV_FORMAT_STRING)
    mpv_set_wakeup_callback(handle, { context in
      let mpv = Unmanaged<Mpv>.fromOpaque(context!).takeUnretainedValue()
      mpv.events.async { mpv.drain() }
    }, Unmanaged.passUnretained(self).toOpaque())
  }

  private func drain() {
    while !closed, let event = mpv_wait_event(handle, 0)?.pointee, event.event_id != MPV_EVENT_NONE {
      switch event.event_id {
      case MPV_EVENT_PLAYBACK_RESTART: tell(.restarted)
      case MPV_EVENT_END_FILE:
        guard let end = event.data?.assumingMemoryBound(to: mpv_event_end_file.self).pointee else { break }
        // With keep-open, reaching the end isn't one: the file was empty or broken.
        if end.reason == MPV_END_FILE_REASON_ERROR || end.reason == MPV_END_FILE_REASON_EOF {
          tell(.failed(entry: end.playlist_entry_id))
        }
      case MPV_EVENT_START_FILE:
        guard let start = event.data?.assumingMemoryBound(to: mpv_event_start_file.self).pointee else { break }
        tell(.started(entry: start.playlist_entry_id))
      case MPV_EVENT_LOG_MESSAGE:
        guard let message = event.data?.assumingMemoryBound(to: mpv_event_log_message.self).pointee else { break }
        let line = "\(String(cString: message.prefix)): \(String(cString: message.text).trimmingCharacters(in: .whitespacesAndNewlines))"
        DispatchQueue.main.async { self.lastError = line }
      case MPV_EVENT_PROPERTY_CHANGE:
        guard let property = event.data?.assumingMemoryBound(to: mpv_event_property.self).pointee else { break }
        let name = String(cString: property.name)
        if name == "track-list" {
          guard property.format == MPV_FORMAT_STRING, let data = property.data,
                let text = data.assumingMemoryBound(to: UnsafePointer<CChar>?.self).pointee else { break }
          tell(.tracks(String(cString: text)))
        } else if property.format == MPV_FORMAT_FLAG, let data = property.data {
          tell(.flag(name, data.assumingMemoryBound(to: Int32.self).pointee != 0))
        } else if property.format == MPV_FORMAT_INT64, let data = property.data {
          tell(.number(name, Int(data.assumingMemoryBound(to: Int64.self).pointee)))
        }
      default: break
      }
    }
  }

  private func tell(_ event: MpvEvent) {
    DispatchQueue.main.async { self.onEvent?(event) }
  }

  func forget() { lastError = "" }

  /// In the order they were asked. What needs an answer passes it on to the main thread itself.
  func ask(_ work: @escaping (Desk) -> Void) {
    desk.async { work(Desk(handle: self.handle)) }
  }

  /// Ending connections can take a moment, so this returns at once. `first` runs before mpv goes.
  func close(first: @escaping () -> Void) {
    onEvent = nil
    mpv_set_wakeup_callback(handle, nil, nil)
    desk.async {
      self.events.sync { self.closed = true }
      first()
      mpv_terminate_destroy(self.handle)
    }
  }
}

/// What can be asked of mpv, off the main thread.
struct Desk {
  fileprivate let handle: OpaquePointer

  func command(_ words: String...) {
    var pointers = words.map { UnsafePointer<CChar>(strdup($0)) }
    pointers.append(nil)
    mpv_command(handle, &pointers)
    for pointer in pointers { free(UnsafeMutablePointer(mutating: pointer)) }
  }

  /// Returns the number that mpv's events use for this file.
  func load(_ uri: String, from start: Double) -> Int64 {
    var pointers = ["loadfile", uri, "replace", "-1", "start=\(start)"].map { UnsafePointer<CChar>(strdup($0)) }
    pointers.append(nil)
    defer { for pointer in pointers { free(UnsafeMutablePointer(mutating: pointer)) } }
    var result = mpv_node()
    guard mpv_command_ret(handle, &pointers, &result) >= 0 else { return -1 }
    defer { mpv_free_node_contents(&result) }
    guard result.format == MPV_FORMAT_NODE_MAP, let list = result.u.list?.pointee else { return -1 }
    for index in 0..<Int(list.num) where String(cString: list.keys[index]!) == "playlist_entry_id" {
      return list.values[index].u.int64
    }
    return -1
  }

  func set(_ name: String, _ value: String) { mpv_set_property_string(handle, name, value) }
  func set(_ name: String, _ value: Bool) { set(name, value ? "yes" : "no") }
  func set(_ name: String, _ value: Double) {
    var value = value
    mpv_set_property(handle, name, MPV_FORMAT_DOUBLE, &value)
  }

  func string(_ name: String) -> String? {
    guard let text = mpv_get_property_string(handle, name) else { return nil }
    defer { mpv_free(text) }
    return String(cString: text)
  }

  func double(_ name: String) -> Double? {
    var value = 0.0
    return mpv_get_property(handle, name, MPV_FORMAT_DOUBLE, &value) >= 0 && value.isFinite ? value : nil
  }
}
