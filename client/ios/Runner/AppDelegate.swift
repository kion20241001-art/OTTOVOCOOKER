import Flutter
import UIKit
import ARKit
import RealityKit
import AVFoundation
import CryptoKit

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    if let registrar = engineBridge.pluginRegistry.registrar(forPlugin: "OttovoNativeAR") {
      let channel = FlutterMethodChannel(name: "ottovo/legacy_ar", binaryMessenger: registrar.messenger())
      channel.setMethodCallHandler { call, result in
        switch call.method {
        case "capability": result(ARWorldTrackingConfiguration.isSupported)
        case "prepareSession":
          guard ARWorldTrackingConfiguration.isSupported else { result(false); return }
          AVCaptureDevice.requestAccess(for: .video) { granted in DispatchQueue.main.async { result(granted) } }
        default: result(FlutterMethodNotImplemented)
        }
      }
      registrar.register(ArViewFactory(registrar), withId: "ottovo/ar_view")
    }
  }
}

// Bundled review samples only. Session ownership is scoped to one platform view.
private final class ArEventStream: NSObject, FlutterStreamHandler {
  var sink: FlutterEventSink?
  func onListen(withArguments arguments: Any?, eventSink events: @escaping FlutterEventSink) -> FlutterError? { sink = events; return nil }
  func onCancel(withArguments arguments: Any?) -> FlutterError? { sink = nil; return nil }
}

private final class ArViewFactory: NSObject, FlutterPlatformViewFactory {
  let registrar: FlutterPluginRegistrar
  init(_ registrar: FlutterPluginRegistrar) { self.registrar = registrar }
  func create(withFrame frame: CGRect, viewIdentifier viewId: Int64, arguments args: Any?) -> FlutterPlatformView {
    NativeArView(frame: frame, id: viewId, registrar: registrar)
  }
}

private final class NativeArView: NSObject, FlutterPlatformView, ARSessionDelegate {
  private let camera: ARView
  private let registrar: FlutterPluginRegistrar
  private let channel: FlutterMethodChannel
  private let surfaces = ArEventStream(), transforms = ArEventStream()
  private let surfaceChannel: FlutterEventChannel, transformChannel: FlutterEventChannel
  private var closed = false
  private var staged: [String: Entity] = [:]
  private var selected: ARRaycastResult?
  private var selectedId: String?, activeContact: String?, active: String?
  private var selectedAt: TimeInterval = 0, lastFrame: TimeInterval = 0
  private var anchor: AnchorEntity?
  private var nativeAnchor: ARAnchor?
  private var backgroundObserver: NSObjectProtocol?

  init(frame: CGRect, id: Int64, registrar: FlutterPluginRegistrar) {
    self.registrar = registrar
    camera = ARView(frame: frame, cameraMode: .ar, automaticallyConfigureSession: false)
    let prefix = "ottovo/legacy_ar/\(id)"
    channel = FlutterMethodChannel(name: prefix, binaryMessenger: registrar.messenger())
    surfaceChannel = FlutterEventChannel(name: prefix + "/surfaces", binaryMessenger: registrar.messenger())
    transformChannel = FlutterEventChannel(name: prefix + "/transforms", binaryMessenger: registrar.messenger())
    super.init()
    camera.session.delegate = self
    camera.session.delegateQueue = .main
    surfaceChannel.setStreamHandler(surfaces)
    transformChannel.setStreamHandler(transforms)
    channel.setMethodCallHandler { [weak self] call, result in
      guard let self = self else { result(FlutterError(code: "AR_CLOSED", message: "请重新扫描", details: nil)); return }
      do { result(try self.handle(call)) }
      catch { result(FlutterError(code: "AR_OPERATION", message: "操作未完成，请重新点选接触面或扫描", details: nil)) }
    }
    camera.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tap(_:))))
    camera.isAccessibilityElement = true
    camera.accessibilityLabel = "厨房AR相机，扫描到台面后可选择画面中央接触位置"
    camera.accessibilityCustomActions = [UIAccessibilityCustomAction(name: "选择画面中央", target: self, selector: #selector(selectCentre))]
    backgroundObserver = NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in self?.close() }
  }
  func view() -> UIView { camera }
  private func require(_ condition: Bool) throws { if !condition { throw ArFailure.invalid } }
  private enum ArFailure: Error { case invalid }
  private var tracking: Bool {
    guard let frame = camera.session.currentFrame, case .normal = frame.camera.trackingState else { return false }
    return anchor == nil || anchor?.isAnchored == true
  }
  private static func matrix(_ m: simd_float4x4) -> [Float] { [m.columns.0, m.columns.1, m.columns.2, m.columns.3].flatMap { [$0.x, $0.y, $0.z, $0.w] } }
  private static func rigid(_ m: simd_float4x4) -> Bool {
    let a = matrix(m)
    guard a.allSatisfy({ $0.isFinite }), abs(a[3]) < 0.00001, abs(a[7]) < 0.00001, abs(a[11]) < 0.00001, abs(a[15]-1) < 0.00001 else { return false }
    let r = simd_float3x3(SIMD3(m.columns.0.x,m.columns.0.y,m.columns.0.z), SIMD3(m.columns.1.x,m.columns.1.y,m.columns.1.z), SIMD3(m.columns.2.x,m.columns.2.y,m.columns.2.z))
    let unit = r.transpose * r
    return abs(simd_determinant(r)-1) < 0.00001 && (0..<3).allSatisfy { i in (0..<3).allSatisfy { j in abs(unit[i][j] - (i == j ? 1 : 0)) < 0.00001 } }
  }
  @objc private func tap(_ recognizer: UITapGestureRecognizer) { select(at: recognizer.location(in: camera)) }
  @objc private func selectCentre() -> Bool { select(at: CGPoint(x: camera.bounds.midX, y: camera.bounds.midY)); return true }
  private func select(at point: CGPoint) {
    guard !closed, tracking, let query = camera.makeRaycastQuery(from: point, allowing: .existingPlaneGeometry, alignment: .horizontal), let hit = camera.session.raycast(query).first, let plane = hit.anchor as? ARPlaneAnchor, plane.alignment == .horizontal, hit.worldTransform.columns.1.y > 0.95, Self.rigid(hit.worldTransform) else { return }
    selected = hit; selectedId = UUID().uuidString; selectedAt = ProcessInfo.processInfo.systemUptime
    emit(true)
  }
  private func emit(_ tracking: Bool) {
    guard let id = selectedId, let hit = selected else { return }
    surfaces.sink?(["anchor_id": id, "world_transform": Self.matrix(hit.worldTransform), "tracking": tracking, "horizontal": true, "reliable": false, "describes_pot_contact": false])
  }
  private func handle(_ call: FlutterMethodCall) throws -> Any? {
    if call.method == "disposeSessionAndCamera" { close(); return nil }
    try require(!closed)
    let args = call.arguments as? [String: Any] ?? [:]
    switch call.method {
    case "capability": return ARWorldTrackingConfiguration.isSupported
    case "scanHorizontalPlanes":
      let config = ARWorldTrackingConfiguration(); config.planeDetection = [.horizontal]
      camera.session.run(config, options: [.resetTracking, .removeExistingAnchors]); return nil
    case "stageCompleteRelease":
      try require(staged.count < 3 && args["auto_normalize"] as? Bool == false && args["enable_pinch"] as? Bool == false)
      let scale = args["product_scale"] as? [Double] ?? []
      try require(scale == [1,1,1])
      guard let manifest = args["manifest"] as? [String: Any], let sample = manifest["sample_id"] as? String, ["pot","zhazha"].contains(sample) else { throw ArFailure.invalid }
      let records = try JSONSerialization.jsonObject(with: asset("samples.json")) as? [String: Any]
      guard let items = records?["items"] as? [[String: Any]], let record = items.first(where: { $0["id"] as? String == sample }), let ios = record["ios"] as? [String: Any] else { throw ArFailure.invalid }
      let data = try asset(sample + ".usdz")
      try require(data.count <= 16 * 1024 * 1024 && data.count == (ios["bytes"] as? Int))
      let hash = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
      try require(hash == (ios["sha256"] as? String))
      let entity = try Entity.load(contentsOf: assetURL(sample + ".usdz"))
      try require(Self.rigid(entity.transform.matrix))
      let handle = UUID().uuidString; staged[handle] = entity; return handle
    case "commitStagedRelease", "restoreRelease":
      guard let handle = args["handle"] as? String, let entity = staged[handle], let contact = args["contact"] as? [String: Any], let id = contact["anchor_id"] as? String, let height = contact["height_offset_m"] as? Double else { throw ArFailure.invalid }
      try require(tracking && contact["source"] as? String == "manualHeightReference" && height.isFinite && (0...0.2).contains(height))
      let matrix: simd_float4x4
      if id == activeContact, let old = anchor, old.isAnchored { matrix = old.transformMatrix(relativeTo: nil) }
      else {
        try require(id == selectedId && ProcessInfo.processInfo.systemUptime - selectedAt <= 10)
        guard let hit = selected, let planeId = hit.anchor?.identifier else { throw ArFailure.invalid }
        try require(camera.session.currentFrame?.anchors.contains(where: { $0.identifier == planeId }) == true)
        matrix = hit.worldTransform
      }
      try require(Self.rigid(matrix))
      let arAnchor = ARAnchor(transform: matrix)
      // AnchorEntity uses the very same ARAnchor instance registered with the session.
      let root = AnchorEntity(anchor: arAnchor)
      let oldAnchor = anchor, oldNative = nativeAnchor
      staged[active ?? ""]?.removeFromParent()
      entity.removeFromParent(); entity.position = SIMD3(0, Float(height), 0)
      root.addChild(entity); camera.session.add(anchor: arAnchor); camera.scene.addAnchor(root)
      anchor = root; nativeAnchor = arAnchor; active = handle; activeContact = id
      oldAnchor?.removeFromParent(); if let oldNative = oldNative { camera.session.remove(anchor: oldNative) }
      return nil
    case "discardRelease":
      guard let handle = args["handle"] as? String else { throw ArFailure.invalid }
      try require(handle != active); staged.removeValue(forKey: handle)?.removeFromParent(); return nil
    case "setProductPose":
      guard let p = args["position"] as? [Double], p.count == 3, let yaw = args["yaw_radians"] as? Double, let entity = staged[active ?? ""] else { throw ArFailure.invalid }
      try require(tracking && p.allSatisfy({ $0.isFinite }) && abs(p[0]) <= 2 && (0...0.2).contains(p[1]) && abs(p[2]) <= 2 && yaw.isFinite && abs(yaw) <= 6.284)
      entity.position = SIMD3(Float(p[0]), Float(p[1]), Float(p[2])); entity.orientation = simd_quatf(angle: Float(yaw), axis: SIMD3(0,1,0)); return nil
    default: return FlutterMethodNotImplemented
    }
  }
  private func assetURL(_ name: String) throws -> URL {
    let key = registrar.lookupKey(forAsset: "assets/ar/" + name)
    guard let path = Bundle.main.path(forResource: key, ofType: nil) else { throw ArFailure.invalid }
    return URL(fileURLWithPath: path)
  }
  private func asset(_ name: String) throws -> Data { try Data(contentsOf: assetURL(name)) }
  func session(_ session: ARSession, didUpdate frame: ARFrame) {
    guard !closed, frame.timestamp - lastFrame > 0.25 else { return }; lastFrame = frame.timestamp
    if !tracking { emit(false) }
    anchor?.isEnabled = tracking
    if let entity = staged[active ?? ""], let root = anchor {
      let chain = [entity.transform.matrix, root.transformMatrix(relativeTo: nil)]
      if chain.allSatisfy(Self.rigid) { transforms.sink?(chain.map(Self.matrix)) }
      else { surfaces.sink?(FlutterError(code: "AR_SCALE", message: "模型比例异常，请重新扫描", details: nil)); close() }
    }
  }
  func session(_ session: ARSession, didFailWithError error: Error) { surfaces.sink?(FlutterError(code: "AR_SESSION", message: "AR会话不可用，请返回重试", details: nil)); close() }
  func sessionWasInterrupted(_ session: ARSession) { surfaces.sink?(FlutterError(code: "AR_INTERRUPTED", message: "相机会话已中断，请重新扫描", details: nil)); close() }
  private func close() {
    guard !closed else { return }; closed = true
    camera.session.pause(); camera.session.delegate = nil
    camera.scene.anchors.removeAll(); staged.removeAll(); selected = nil; anchor = nil
    channel.setMethodCallHandler(nil); surfaceChannel.setStreamHandler(nil); transformChannel.setStreamHandler(nil)
    surfaces.sink = nil; transforms.sink = nil
    if let observer = backgroundObserver { NotificationCenter.default.removeObserver(observer); backgroundObserver = nil }
  }
  deinit { close() }
}
