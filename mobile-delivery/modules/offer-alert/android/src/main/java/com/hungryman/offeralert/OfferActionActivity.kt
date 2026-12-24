package com.hungryman.offeralert

import android.app.Activity
import android.os.Bundle

/** Invisible: the notification's Accept / View buttons land here, record the action and open the app. */
class OfferActionActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val action = intent?.action
    if (action == OfferAlertService.ACTION_ACCEPT || action == OfferAlertService.ACTION_VIEW) {
      val key = intent.getStringExtra(OfferAlertService.EXTRA_KEY)
      if (OfferAlertService.currentOffer()?.first?.key == key) {
        if (action == OfferAlertService.ACTION_ACCEPT) OfferAlertService.acceptCurrent(key)
        else OfferAlertService.viewCurrent(key)
      } else {
        OfferAlertService.openApp(this)
      }
    }
    finish()
  }
}
