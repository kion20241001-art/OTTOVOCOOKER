package com.ottovo.ottovocooker_client

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import com.google.ar.core.*
import io.flutter.FlutterInjector
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.*
import io.flutter.plugin.platform.PlatformView
import io.flutter.plugin.platform.PlatformViewFactory
import io.github.sceneview.ar.ARSceneView
import io.github.sceneview.ar.node.AnchorNode
import io.github.sceneview.math.*
import io.github.sceneview.node.ModelNode
import io.github.sceneview.model.model
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.util.UUID
import org.json.JSONObject

class MainActivity : FlutterFragmentActivity() {
    private var permissionResult: MethodChannel.Result? = null
    override fun configureFlutterEngine(engine: FlutterEngine) {
        super.configureFlutterEngine(engine)
        val messenger=engine.dartExecutor.binaryMessenger
        MethodChannel(messenger,"ottovo/legacy_ar").setMethodCallHandler { call,result ->
            when(call.method) {
                "capability" -> ArCoreApk.getInstance().checkAvailabilityAsync(this) { a -> result.success(a.isSupported) }
                "prepareSession" -> try {
                    if(permissionResult!=null) result.error("AR_BUSY","已有权限请求",null)
                    else if(ArCoreApk.getInstance().requestInstall(this,true)==ArCoreApk.InstallStatus.INSTALL_REQUESTED)
                        result.error("AR_INSTALL","请完成AR服务安装后重试",null)
                    else if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED) {
                        permissionResult=result
                        requestPermissions(arrayOf(Manifest.permission.CAMERA),8071)
                    } else result.success(true)
                } catch(_:Exception) { result.error("AR_UNAVAILABLE","此设备的AR服务暂不可用",null) }
                else -> result.notImplemented()
            }
        }
        engine.platformViewsController.registry.registerViewFactory("ottovo/ar_view",object:PlatformViewFactory(StandardMessageCodec.INSTANCE) {
            override fun create(context:Context,id:Int,args:Any?):PlatformView = NativeArView(this@MainActivity,messenger,id)
        })
    }
    override fun onRequestPermissionsResult(requestCode:Int,permissions:Array<out String>,grantResults:IntArray) {
        super.onRequestPermissionsResult(requestCode,permissions,grantResults)
        if(requestCode==8071) {
            permissionResult?.success(grantResults.firstOrNull()==PackageManager.PERMISSION_GRANTED)
            permissionResult=null
        }
    }
    override fun onDestroy() {
        permissionResult?.error("AR_CLOSED","页面已关闭",null);permissionResult=null
        super.onDestroy()
    }
}

private class EventSinkHandler(val changed:(EventChannel.EventSink?)->Unit):EventChannel.StreamHandler {
    override fun onListen(arguments:Any?,events:EventChannel.EventSink) = changed(events)
    override fun onCancel(arguments:Any?) = changed(null)
}

/** View-scoped channels prevent disposal of an old page from closing a new AR session. */
private class NativeArView(
    val activity:MainActivity,messenger:BinaryMessenger,id:Int
):PlatformView,DefaultLifecycleObserver {
    private val prefix="ottovo/legacy_ar/$id"
    private val methods=MethodChannel(messenger,prefix)
    private val surfaceChannel=EventChannel(messenger,"$prefix/surfaces")
    private val transformChannel=EventChannel(messenger,"$prefix/transforms")
    private var surfaces:EventChannel.EventSink?=null
    private var transforms:EventChannel.EventSink?=null
    private var closed=false
    private var selected:HitResult?=null
    private var selectedId:String?=null
    private var selectedAt=0L
    private var activeContact:String?=null
    private var active:String?=null
    private var anchor:AnchorNode?=null
    private val staged=mutableMapOf<String,ModelNode>()
    private var lastFrame=0L
    private var tapX:Float?=null
    private var tapY:Float?=null
    private val scene=object:ARSceneView(activity,sharedActivity=activity,sharedLifecycle=activity.lifecycle) {
        override fun performClick():Boolean {
            super.performClick()
            selectAt(tapX ?: width/2f,tapY ?: height/2f)
            tapX=null;tapY=null
            return true
        }
    }.apply {
        isClickable=true
        contentDescription="扫描到水平面后，双击选择画面中央接触位置"
        planeRenderer.isEnabled=true
        sessionConfiguration={_,config -> config.planeFindingMode=Config.PlaneFindingMode.HORIZONTAL
            config.depthMode=Config.DepthMode.DISABLED
            config.instantPlacementMode=Config.InstantPlacementMode.DISABLED }
    }
    init {
        activity.lifecycle.addObserver(this)
        surfaceChannel.setStreamHandler(EventSinkHandler { surfaces=it })
        transformChannel.setStreamHandler(EventSinkHandler { transforms=it })
        scene.onSessionFailed={ surfaces?.error("AR_SESSION","相机或AR会话启动失败，请返回重试",null) }
        scene.onSessionUpdated={_,frame ->
            if(!closed && SystemClock.elapsedRealtime()-lastFrame>250) {
                lastFrame=SystemClock.elapsedRealtime()
                val tracking=frame.camera.trackingState==TrackingState.TRACKING &&
                    (anchor==null || anchor?.trackingState==TrackingState.TRACKING)
                if(!tracking) selectedId?.let { emitHit(it,false) }
                anchor?.isVisible=tracking
                active?.let { key ->
                    staged[key]?.let { node ->
                        val chain=listOf(node.transform.toColumnsFloatArray(),anchor!!.transform.toColumnsFloatArray())
                        if(chain.any { !ArPosePolicy.rigid(it) }) {
                            surfaces?.error("AR_SCALE","模型比例异常，已关闭AR",null);dispose()
                        } else transforms?.success(chain.map { m -> m.map { it.toDouble() } })
                    }
                }
            }
        }
        scene.setOnTouchListener { view,event ->
            if(event.action==MotionEvent.ACTION_UP && !closed) {
                tapX=event.x;tapY=event.y;view.performClick()
            }
            true // No built-in scale/drag gestures may modify the cookware node.
        }
        methods.setMethodCallHandler { call,result ->
            if(closed && call.method!="disposeSessionAndCamera") {
                result.error("AR_CLOSED","请重新扫描",null)
            } else try {
                when(call.method) {
                    "capability" -> result.success(!closed)
                    "scanHorizontalPlanes" -> result.success(null)
                    "stageCompleteRelease" -> result.success(stage(call))
                    "commitStagedRelease","restoreRelease" -> { commit(call);result.success(null) }
                    "discardRelease" -> { discard(call.argument<String>("handle")?:error("handle"));result.success(null) }
                    "setProductPose" -> {
                        check(scene.frame?.camera?.trackingState==TrackingState.TRACKING && anchor?.trackingState==TrackingState.TRACKING)
                        val p=ArPosePolicy.position(call.argument<List<*>>("position"))
                        val yaw=ArPosePolicy.yaw(call.argument<Number>("yaw_radians"))
                        val node=staged[active]?:error("No model")
                        node.position=Position(p[0],p[1],p[2]);node.rotation=Rotation(0f,yaw*180f/Math.PI.toFloat(),0f)
                        result.success(null)
                    }
                    "disposeSessionAndCamera" -> { dispose();result.success(null) }
                    else -> result.notImplemented()
                }
            } catch(_:Exception) { result.error("AR_OPERATION","操作未完成，请重新点选接触面或扫描",null) }
        }
    }
    private fun selectAt(x:Float,y:Float) {
        if(closed)return
        val hit=scene.hitTestAR(x,y,planeTypes=setOf(Plane.Type.HORIZONTAL_UPWARD_FACING))
        if(hit!=null && scene.frame?.camera?.trackingState==TrackingState.TRACKING) {
            selected=hit;selectedId=UUID.randomUUID().toString();selectedAt=SystemClock.elapsedRealtime()
            emitHit(selectedId!!,true)
        }
    }
    private fun asset(name:String)=FlutterInjector.instance().flutterLoader().getLookupKeyForAsset("assets/ar/$name")
    private fun emitHit(id:String,tracking:Boolean) {
        val matrix=FloatArray(16)
        selected?.hitPose?.toMatrix(matrix,0)
        surfaces?.success(mapOf("anchor_id" to id,"world_transform" to matrix.map { it.toDouble() },
            "tracking" to tracking,"horizontal" to true,"reliable" to false,"describes_pot_contact" to false))
    }
    private fun stage(call:MethodCall):String {
        check(staged.size<3)
        check(call.argument<Boolean>("auto_normalize")==false && call.argument<Boolean>("enable_pinch")==false)
        val scale=call.argument<List<Number>>("product_scale")?:error("scale")
        require(scale.size==3 && scale.all { it.toDouble()==1.0 })
        val manifest=call.argument<Map<String,Any?>>("manifest")?:error("manifest")
        val sample=manifest["sample_id"] as? String ?: error("Only bundled reviewed test samples are enabled")
        require(sample in setOf("pot","zhazha"))
        val catalogue=JSONObject(activity.assets.open(asset("samples.json")).bufferedReader().use { it.readText() }).getJSONArray("items")
        val record=(0 until catalogue.length()).map { catalogue.getJSONObject(it) }.first { it.getString("id")==sample }
        val bytes=activity.assets.open(asset("$sample.glb")).use { it.readBytes() }
        require(bytes.size<=16*1024*1024 && bytes.size==record.getInt("bytes"))
        val digest=MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
        require(digest==record.getString("sha256"))
        val buffer=ByteBuffer.allocateDirect(bytes.size).apply { put(bytes);flip() }
        val model=scene.modelLoader.createModelInstance(buffer)
        val node=ModelNode(modelInstance=model,autoAnimate=false,scaleToUnits=null,centerOrigin=null).apply { isEditable=false }
        val handle=UUID.randomUUID().toString();staged[handle]=node
        return handle
    }
    private fun commit(call:MethodCall) {
        val handle=call.argument<String>("handle")?:error("handle")
        val node=staged[handle]?:error("Unknown model")
        val contact=call.argument<Map<String,Any?>>("contact")?:error("contact")
        val id=contact["anchor_id"] as? String ?: error("contact")
        require(contact["source"]=="manualHeightReference")
        val height=(contact["height_offset_m"] as? Number)?.toFloat()?:error("height")
        ArPosePolicy.position(listOf(0,height,0))
        check(scene.frame?.camera?.trackingState==TrackingState.TRACKING)
        val nextAnchor=if(id==activeContact && anchor?.trackingState==TrackingState.TRACKING) {
            scene.session!!.createAnchor(anchor!!.anchor.pose)
        } else {
            check(id==selectedId && SystemClock.elapsedRealtime()-selectedAt<=10000)
            val hit=selected?:error("Select a surface")
            check(hit.trackable.trackingState==TrackingState.TRACKING)
            hit.createAnchor()
        }
        val next=AnchorNode(scene.engine,nextAnchor).apply { isEditable=false }
        node.parent=next;node.position=Position(0f,height,0f)
        scene.addChildNode(next)
        val old=anchor
        staged[active]?.takeIf { it !== node }?.parent=null
        anchor=next;active=handle;activeContact=id
        if(old!=null) { scene.removeChildNode(old);old.destroy() }
    }
    private fun discard(handle:String) {
        require(handle!=active) { "Cannot discard the displayed model" }
        staged.remove(handle)?.let { node ->
            node.parent=null
            scene.modelLoader.destroyModel(node.modelInstance.model)
        }
    }
    override fun getView():View=scene
    override fun onPause(owner:LifecycleOwner) { dispose() }
    override fun dispose() {
        if(closed)return
        closed=true
        runCatching { scene.session?.pause() } // Release the camera before the SDK closes its session off-thread.
        scene.lifecycle=null
        methods.setMethodCallHandler(null)
        surfaceChannel.setStreamHandler(null);transformChannel.setStreamHandler(null)
        surfaces=null;transforms=null
        activity.lifecycle.removeObserver(this)
        runCatching { anchor?.let { scene.removeChildNode(it);it.destroy() } };anchor=null
        staged.clear();active=null;selected=null
        scene.destroy()
    }
}

