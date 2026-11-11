package com.ottovo.ottovocooker_client
import org.junit.Assert.*
import org.junit.Test
class ArPosePolicyTest {
    @Test fun rejectInvalidGeometry() {
        val identity=floatArrayOf(1f,0f,0f,0f,0f,1f,0f,0f,0f,0f,1f,0f,0f,0f,0f,1f)
        assertTrue(ArPosePolicy.rigid(identity))
        for(value in listOf(2f,-1f,Float.NaN)) assertFalse(ArPosePolicy.rigid(identity.copyOf().apply { this[0]=value }))
        assertFalse(ArPosePolicy.rigid(identity.copyOf().apply { this[4]=.2f }))
        assertArrayEquals(floatArrayOf(0f,.15f,0f),ArPosePolicy.position(listOf(0,.15,0)),0f)
        for(p in listOf(listOf(0,-.01,0),listOf(0,.201,0),listOf(Double.NaN,0,0),listOf(0,0))) {
            assertThrows(IllegalArgumentException::class.java) { ArPosePolicy.position(p) }
        }
        assertThrows(IllegalArgumentException::class.java) { ArPosePolicy.yaw(Double.POSITIVE_INFINITY) }
    }
}
