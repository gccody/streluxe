import AVFoundation
import Libmpv
import UIKit

/// The picture as the system wants it. iOS lets no app draw with the graphics chip in the background,
/// which is where Picture in Picture happens, so mpv draws in memory and the system shows the result.
final class Canvas: UIView {
  override class var layerClass: AnyClass { AVSampleBufferDisplayLayer.self }
  var display: AVSampleBufferDisplayLayer { layer as! AVSampleBufferDisplayLayer }

  /// How the video describes its colours, by mpv's names.
  struct Colours: Equatable {
    var primaries = ""
    var transfer = ""
    var isHdr: Bool { transfer == "pq" || transfer == "hlg" }
  }

  private struct Plan: Equatable {
    var width = 640
    var height = 360
    var colours = Colours()
  }

  /// More than this costs time that a phone screen doesn't show.
  private static let most = (width: 1920.0, height: 1080.0)

  private let queue = DispatchQueue(label: "streluxe.player.picture", qos: .userInteractive)
  private let lock = NSLock()
  private var wanted = Plan()

  // Only touched on `queue`.
  private var context: OpaquePointer?
  private var plan = Plan()
  private var pool: CVPixelBufferPool?
  private var format: CMVideoFormatDescription?

  let timebase: CMTimebase = {
    var timebase: CMTimebase?
    CMTimebaseCreateWithSourceClock(allocator: nil, sourceClock: CMClockGetHostTimeClock(), timebaseOut: &timebase)
    return timebase!
  }()

  override init(frame: CGRect) {
    super.init(frame: frame)
    backgroundColor = .black
    isUserInteractionEnabled = false
    display.videoGravity = .resizeAspect
    display.controlTimebase = timebase
  }

  required init?(coder: NSCoder) { nil }

  /// Has to happen before mpv opens anything.
  func attach(to mpv: Mpv) -> Bool {
    let type = strdup(MPV_RENDER_API_TYPE_SW)
    defer { free(type) }
    var params = [
      mpv_render_param(type: MPV_RENDER_PARAM_API_TYPE, data: type),
      mpv_render_param(type: MPV_RENDER_PARAM_INVALID, data: nil),
    ]
    var created: OpaquePointer?
    guard mpv_render_context_create(&created, mpv.handle, &params) >= 0, let created else { return false }
    queue.sync { context = created }
    mpv_render_context_set_update_callback(created, { me in
      let canvas = Unmanaged<Canvas>.fromOpaque(me!).takeUnretainedValue()
      canvas.queue.async { [weak canvas] in canvas?.draw(always: false) }
    }, Unmanaged.passUnretained(self).toOpaque())
    return true
  }

  /// Returns the rest of the work, to be done before mpv itself goes.
  func detach() -> () -> Void {
    guard let context = queue.sync(execute: { () -> OpaquePointer? in
      defer { self.context = nil }
      return self.context
    }) else { return {} }
    mpv_render_context_set_update_callback(context, nil, nil)
    return { mpv_render_context_free(context) }
  }

  /// `video` and `room` are in pixels. The picture gets the video's own shape, or the room's when it fills it.
  func resize(video: CGSize, room: CGSize, fill: Bool, colours: Colours) {
    guard video.width > 0, video.height > 0, room.width > 0, room.height > 0 else { return }
    let shape = fill ? room : video
    // Never larger than what is in the file, than what fits, or than the limit.
    let detail = fill ? max(room.width / video.width, room.height / video.height) : 1
    let scale = min(
      1 / max(1, detail),
      min(room.width / shape.width, room.height / shape.height),
      min(Self.most.width / max(shape.width, shape.height), Self.most.height / min(shape.width, shape.height))
    )
    let next = Plan(
      width: max(2, Int((shape.width * scale / 2).rounded()) * 2),
      height: max(2, Int((shape.height * scale / 2).rounded()) * 2),
      colours: colours
    )
    lock.lock()
    let changed = next != wanted
    wanted = next
    lock.unlock()
    if changed { redraw() }
  }

  /// Shows the current picture again: after a change of size, or when the system threw it away.
  func redraw() { queue.async { [weak self] in self?.draw(always: true) } }

  func clear() { queue.async { [weak self] in self?.display.flushAndRemoveImage() } }

  private func draw(always: Bool) {
    guard let context else { return }
    let due = mpv_render_context_update(context) & UInt64(MPV_RENDER_UPDATE_FRAME.rawValue) != 0
    guard always || due else { return }
    lock.lock()
    let next = wanted
    lock.unlock()
    if pool == nil || next != plan { prepare(next) }
    guard let pool else { return }
    var buffer: CVPixelBuffer?
    guard CVPixelBufferPoolCreatePixelBuffer(nil, pool, &buffer) == kCVReturnSuccess, let buffer else { return }
    guard render(context, into: buffer) else { return }
    show(buffer)
  }

  private func prepare(_ next: Plan) {
    plan = next
    format = nil
    pool = nil
    let attributes: [CFString: Any] = [
      kCVPixelBufferPixelFormatTypeKey: next.colours.isHdr ? kCVPixelFormatType_ARGB2101010LEPacked : kCVPixelFormatType_32BGRA,
      kCVPixelBufferWidthKey: next.width,
      kCVPixelBufferHeightKey: next.height,
      kCVPixelBufferBytesPerRowAlignmentKey: 64,
      kCVPixelBufferIOSurfacePropertiesKey: [:] as [CFString: Any],
    ]
    CVPixelBufferPoolCreate(nil, nil, attributes as CFDictionary, &pool)
  }

  private func render(_ context: OpaquePointer, into buffer: CVPixelBuffer) -> Bool {
    CVPixelBufferLockBaseAddress(buffer, [])
    defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
    guard let base = CVPixelBufferGetBaseAddress(buffer) else { return false }
    var size = [Int32(plan.width), Int32(plan.height)]
    var stride = CVPixelBufferGetBytesPerRow(buffer)
    var name = Array((plan.colours.isHdr ? "rgb30" : "bgr0").utf8CString)
    return size.withUnsafeMutableBytes { size in
      name.withUnsafeMutableBytes { name in
        withUnsafeMutableBytes(of: &stride) { stride in
          var params = [
            mpv_render_param(type: MPV_RENDER_PARAM_SW_SIZE, data: size.baseAddress),
            mpv_render_param(type: MPV_RENDER_PARAM_SW_FORMAT, data: name.baseAddress),
            mpv_render_param(type: MPV_RENDER_PARAM_SW_STRIDE, data: stride.baseAddress),
            mpv_render_param(type: MPV_RENDER_PARAM_SW_POINTER, data: base),
            mpv_render_param(type: MPV_RENDER_PARAM_INVALID, data: nil),
          ]
          return mpv_render_context_render(context, &params) >= 0
        }
      }
    }
  }

  private func show(_ buffer: CVPixelBuffer) {
    describe(buffer)
    if format == nil { CMVideoFormatDescriptionCreateForImageBuffer(allocator: nil, imageBuffer: buffer, formatDescriptionOut: &format) }
    guard let format else { return }
    var timing = CMSampleTimingInfo(duration: .invalid, presentationTimeStamp: CMTimebaseGetTime(timebase), decodeTimeStamp: .invalid)
    var sample: CMSampleBuffer?
    CMSampleBufferCreateReadyWithImageBuffer(
      allocator: nil, imageBuffer: buffer, formatDescription: format, sampleTiming: &timing, sampleBufferOut: &sample
    )
    guard let sample else { return }
    // mpv hands over each picture at the moment it is due.
    if let all = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: true) as? [NSMutableDictionary] {
      all.first?[kCMSampleAttachmentKey_DisplayImmediately] = true
    }
    if display.status == .failed || display.requiresFlushToResumeDecoding { display.flush() }
    display.enqueue(sample)
  }

  /// The picture keeps the video's own colours; the system fits them to the screen, HDR included.
  private func describe(_ buffer: CVPixelBuffer) {
    let primaries = switch plan.colours.primaries {
    case "bt.2020": kCVImageBufferColorPrimaries_ITU_R_2020
    case "display-p3": kCVImageBufferColorPrimaries_P3_D65
    case "dci-p3": kCVImageBufferColorPrimaries_DCI_P3
    case "bt.601-525": kCVImageBufferColorPrimaries_SMPTE_C
    case "bt.601-625": kCVImageBufferColorPrimaries_EBU_3213
    default: kCVImageBufferColorPrimaries_ITU_R_709_2
    }
    let transfer = switch plan.colours.transfer {
    case "pq": kCVImageBufferTransferFunction_SMPTE_ST_2084_PQ
    case "hlg": kCVImageBufferTransferFunction_ITU_R_2100_HLG
    default: kCVImageBufferTransferFunction_ITU_R_709_2
    }
    CVBufferSetAttachment(buffer, kCVImageBufferColorPrimariesKey, primaries, .shouldPropagate)
    CVBufferSetAttachment(buffer, kCVImageBufferTransferFunctionKey, transfer, .shouldPropagate)
  }
}
