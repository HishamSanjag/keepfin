package app.keepfin.core.places

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class LinkWordsTest {
    @Test fun routesAreToldApartByHowTheyReachTheServer() {
        val cases = mapOf(
            "http://192.168.1.10:8420" to "home", "http://10.0.0.5:8420" to "home", "http://172.20.1.1" to "home",
            "http://nas.local:8420" to "home", "http://nas:8420" to "home", "http://home.tail1234.ts.net:8420" to "tailscale",
            "http://100.101.1.2:8420" to "tailscale", "http://100.64.0.1:1" to "tailscale", "http://100.127.255.255:1" to "tailscale",
            "http://100.63.1.2:8420" to "web", "http://100.128.1.2:8420" to "web", "http://localhost:8420" to "pc",
            "http://127.0.0.1:8420" to "pc", "https://keepfin.example.com" to "web", "not a url" to "web", "box.ts.net" to "tailscale",
        )
        for ((address, route) in cases) assertEquals(route, LinkWords.route(address), address)
    }

    @Test fun everyStateHasWordsAndTone() {
        val pc = "this PC"
        LinkWords.view("connected", "home", pc).let { assertEquals("Home server", it.label); assertEquals("Connected through your home network", it.detail); assertEquals("success", it.tone) }
        assertEquals("Home server · Tailscale", LinkWords.view("connected", "tailscale", pc).label)
        assertEquals("Home server · this PC", LinkWords.view("connected", "pc", pc).label)
        assertEquals("Home server", LinkWords.view("connected", "web", pc).label)
        assertEquals("busy", LinkWords.view("syncing", "home", pc).tone)
        LinkWords.view("offline", "home", "this phone").let { assertEquals("Server off · working on this phone", it.label); assertEquals("warning", it.tone) }
        assertEquals("Sign in again", LinkWords.view("signedOut", "home", pc).label)
        assertEquals("danger", LinkWords.view("removed", "home", pc).tone)
        assertEquals("Paused", LinkWords.view("paused", "home", pc).label)
        LinkWords.view("none", "web", pc).let { assertEquals("This PC", it.label); assertEquals("Your library is on this PC.", it.detail); assertEquals("muted", it.tone) }
        assertEquals("This phone", LinkWords.view("none", "web", "this phone").label)
    }

    @Test fun statusPillOnlyWhenSomethingIsNotNormal() {
        assertEquals(null, LinkWords.pill("connected", "this PC", true))
        assertEquals(null, LinkWords.pill("none", "this phone", false))
        assertEquals("Server off · working on this PC", LinkWords.pill("offline", "this PC", true))
        assertEquals("Server off", LinkWords.pill("offline", "this phone", false))
        assertEquals("Syncing…", LinkWords.pill("syncing", "this phone", false))
        assertEquals("Sign in again", LinkWords.pill("signedOut", "this PC", true))
        assertEquals("Server paused", LinkWords.pill("paused", "this PC", true))
        assertEquals("Removed from the server", LinkWords.pill("removed", "this phone", false))
    }

    @Test fun menuItems() {
        assertEquals("Pause using the server", LinkWords.menu("connected").pause)
        assertEquals("Leave the server", LinkWords.menu("offline").leave)
        assertNull(LinkWords.menu("connected").forget)
        assertEquals("Forget the server", LinkWords.menu("removed").forget)
        assertNull(LinkWords.menu("removed").leave)
        assertNull(LinkWords.menu("none").pause)
    }

    @Test fun dialogs() {
        LinkWords.pauseDialog(12, "3.4 GB", "this PC").let {
            assertEquals("12 items (3.4 GB) are only on your server. Get them on this PC first?", it.message)
            assertEquals("Get them, then pause", it.primary); assertEquals("Pause now", it.secondary); assertEquals("Cancel", it.cancel)
        }
        assertEquals("1 item (2 MB) is only on your server. Get it on this PC first?", LinkWords.pauseDialog(1, "2 MB", "this PC").message)
        assertNull(LinkWords.pauseDialog(0, "", "this PC").secondary)
        LinkWords.leaveDialog(412, 914, "this PC").let {
            assertEquals("This PC keeps the 412 items it holds. 914 items stay only on your server and leave this PC's list.", it.message)
            assertEquals("Leave", it.primary); assertEquals("Cancel", it.cancel)
        }
        assertEquals("This PC keeps the 5 items it holds. Nothing is only on your server.", LinkWords.leaveDialog(5, 0, "this PC").message)
        LinkWords.removedDialog("this PC").let {
            assertEquals("This PC was removed from the server. Its library is now this PC's own; nothing was deleted.", it.message)
            assertEquals("Forget the server", it.primary)
        }
    }
}
