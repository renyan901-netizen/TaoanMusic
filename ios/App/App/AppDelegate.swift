import UIKit
import AVFoundation
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?
    private var lastAppliedMixWithOthers: Bool?

    private func readMixWithOthersPreference() -> Bool {
        let raw = UserDefaults.standard.string(forKey: "CapacitorStorage.tamusic_mix_with_others")
        return raw == "true"
    }

    private func applyAudioSessionCategory(force: Bool = false) {
        let mix = readMixWithOthersPreference()
        if !force, let last = lastAppliedMixWithOthers, last == mix {
            return
        }
        lastAppliedMixWithOthers = mix
        do {
            let session = AVAudioSession.sharedInstance()
            let options: AVAudioSession.CategoryOptions = mix ? [.mixWithOthers] : []
            try session.setCategory(.playback, mode: .default, options: options)
            try session.setActive(true)
        } catch {
            // Non-fatal: continue app execution
        }
    }

    @objc private func handleUserDefaultsChanged() {
        applyAudioSessionCategory(force: false)
    }

    @objc private func handleAudioSessionInterruption(_ notification: Notification) {
        if readMixWithOthersPreference() {
            applyAudioSessionCategory(force: true)
        }
    }

    @objc private func handleAudioRouteChange(_ notification: Notification) {
        if readMixWithOthersPreference() {
            applyAudioSessionCategory(force: true)
        }
    }

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Enable background and lock-screen audio playback for WKWebView <audio>
        // Dynamically supports simultaneous playback (.mixWithOthers) when toggled in app settings
        applyAudioSessionCategory(force: true)

        let nc = NotificationCenter.default
        nc.addObserver(
            self,
            selector: #selector(handleUserDefaultsChanged),
            name: UserDefaults.didChangeNotification,
            object: nil
        )
        nc.addObserver(
            self,
            selector: #selector(handleAudioSessionInterruption(_:)),
            name: AVAudioSession.interruptionNotification,
            object: nil
        )
        nc.addObserver(
            self,
            selector: #selector(handleAudioRouteChange(_:)),
            name: AVAudioSession.routeChangeNotification,
            object: nil
        )
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Re-assert audio session category if WKWebView or another app modified it while backgrounded
        if readMixWithOthersPreference() {
            applyAudioSessionCategory(force: true)
        }
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Called when the app was launched with a url. Feel free to add additional processing here,
        // but if you want the App API to support tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}
