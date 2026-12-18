package com.ottovo.ottovocooker_client

import kotlin.math.abs

/** Shared validation at the native boundary; quantities are metres/radians. */
object ArPosePolicy {
    fun position(value: List<*>?): FloatArray {
        require(value?.size == 3) { "Invalid position" }
        return value!!.map { (it as? Number)?.toFloat() ?: error("Invalid position") }
            .toFloatArray().also { p ->
                require(p.all { it.isFinite() } && abs(p[0]) <= 2 && abs(p[2]) <= 2 && p[1] in 0f..0.2f)
            }
    }
    fun yaw(value: Number?): Float {
        val v = value?.toFloat() ?: error("Invalid rotation")
        require(v.isFinite() && abs(v) <= 6.284f)
        return v
    }
    fun rigid(m: FloatArray): Boolean {
        if (m.size != 16 || m.any { !it.isFinite() } ||
            listOf(3,7,11).any { abs(m[it]) > 1e-5f } || abs(m[15]-1) > 1e-5f) return false
        for (i in 0..2) for (j in 0..2) {
            val dot = (0..2).sumOf { k -> (m[i*4+k]*m[j*4+k]).toDouble() }
            if (abs(dot-(if(i==j) 1.0 else 0.0)) > 1e-5) return false
        }
        val determinant=m[0]*(m[5]*m[10]-m[6]*m[9])-m[4]*(m[1]*m[10]-m[2]*m[9])+m[8]*(m[1]*m[6]-m[2]*m[5])
        return abs(determinant-1) <= 1e-5
    }
}

