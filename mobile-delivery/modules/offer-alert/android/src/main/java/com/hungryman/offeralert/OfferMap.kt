package com.hungryman.offeralert

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import android.location.Location
import android.location.LocationManager
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import com.google.android.gms.maps.CameraUpdateFactory
import com.google.android.gms.maps.GoogleMap
import com.google.android.gms.maps.GoogleMapOptions
import com.google.android.gms.maps.MapView
import com.google.android.gms.maps.model.BitmapDescriptorFactory
import com.google.android.gms.maps.model.LatLng
import com.google.android.gms.maps.model.LatLngBounds
import com.google.android.gms.maps.model.MarkerOptions
import com.google.android.gms.maps.model.PolylineOptions

/**
 * The card's map: straight ("air") lines rider -> pickup -> drop. A lite-mode (static) MapView, so it
 * stays cheap inside the overlay window and never takes the swipe / button touches.
 * Uses the Maps API key react-native-maps puts in the manifest.
 */
object OfferMap {
  private const val TAG = "OfferMap"
  private const val MAX_LOCATION_AGE_MS = 10 * 60_000L
  private const val RIDER_COLOR = 0xFF2563EB.toInt()
  private const val PICKUP_COLOR = 0xFF16A34A.toInt()
  private const val DROP_COLOR = 0xFF111827.toInt()

  fun bind(root: View, offer: OfferData) {
    val box = root.findViewById<FrameLayout>(R.id.hm_offer_map) ?: return
    if (box.tag == offer.key) return
    clear(root)
    val pickup = point(offer.pickupLat, offer.pickupLng)
    val drop = point(offer.dropLat, offer.dropLng)
    if (pickup == null || drop == null) return
    // A map problem (no Play services, bad key) must never stop the offer card.
    try {
      val context = box.context
      val rider = lastRiderLocation(context)
      val map = MapView(context, GoogleMapOptions().liteMode(true).mapToolbarEnabled(false))
      map.onCreate(null)
      map.onResume()
      box.addView(map, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
      box.tag = offer.key
      box.visibility = View.VISIBLE
      map.getMapAsync { googleMap -> draw(map, googleMap, rider, pickup, drop) }
    } catch (e: Exception) {
      Log.w(TAG, "map failed: ${e.message}")
      clear(root)
    }
  }

  fun clear(root: View) {
    val box = root.findViewById<FrameLayout>(R.id.hm_offer_map) ?: return
    (box.getChildAt(0) as? MapView)?.let {
      it.onPause()
      it.onDestroy()
    }
    box.removeAllViews()
    box.tag = null
    box.visibility = View.GONE
  }

  private fun draw(view: MapView, map: GoogleMap, rider: LatLng?, pickup: LatLng, drop: LatLng) {
    val density = view.resources.displayMetrics.density
    // Without a listener a tap on a lite map opens the Google Maps app.
    map.setOnMapClickListener { }
    map.setOnMarkerClickListener { true }

    fun line(from: LatLng, to: LatLng, color: Int) =
      map.addPolyline(PolylineOptions().add(from, to).color(color).width(4 * density))
    fun pin(at: LatLng, letter: String, color: Int) =
      map.addMarker(
        MarkerOptions().position(at).anchor(0.5f, 0.5f)
          .icon(BitmapDescriptorFactory.fromBitmap(badge(letter, color, density))),
      )

    if (rider != null) line(rider, pickup, RIDER_COLOR)
    line(pickup, drop, DROP_COLOR)
    pin(pickup, "P", PICKUP_COLOR)
    pin(drop, "D", DROP_COLOR)
    if (rider != null) pin(rider, "R", RIDER_COLOR)

    val bounds = LatLngBounds.Builder().include(pickup).include(drop)
    if (rider != null) bounds.include(rider)
    // Fit needs the view's size, which is known only after layout.
    view.post {
      if (view.width > 0 && view.height > 0) {
        map.moveCamera(CameraUpdateFactory.newLatLngBounds(bounds.build(), view.width, view.height, (24 * density).toInt()))
      } else {
        map.moveCamera(CameraUpdateFactory.newLatLngZoom(pickup, 13f))
      }
    }
  }

  private fun badge(letter: String, color: Int, density: Float): Bitmap {
    val size = (26 * density).toInt()
    val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    val center = size / 2f
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    paint.color = 0xFFFFFFFF.toInt()
    canvas.drawCircle(center, center, center, paint)
    paint.color = color
    canvas.drawCircle(center, center, center - 2 * density, paint)
    paint.color = 0xFFFFFFFF.toInt()
    paint.textSize = 13 * density
    paint.textAlign = Paint.Align.CENTER
    paint.typeface = Typeface.DEFAULT_BOLD
    canvas.drawText(letter, center, center - (paint.ascent() + paint.descent()) / 2, paint)
    return bitmap
  }

  private fun point(lat: Double?, lng: Double?): LatLng? =
    if (lat == null || lng == null || (lat == 0.0 && lng == 0.0)) null else LatLng(lat, lng)

  /** Last known fix (the app tracks the rider while online); null when old or not permitted. */
  private fun lastRiderLocation(context: Context): LatLng? {
    val permitted = listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
      .any { context.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }
    if (!permitted) return null
    val manager = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
    var best: Location? = null
    for (provider in manager.getProviders(true)) {
      val fix = try {
        manager.getLastKnownLocation(provider)
      } catch (e: SecurityException) {
        null
      } ?: continue
      if (best == null || fix.time > best.time) best = fix
    }
    return best
      ?.takeIf { System.currentTimeMillis() - it.time < MAX_LOCATION_AGE_MS }
      ?.let { LatLng(it.latitude, it.longitude) }
  }
}
