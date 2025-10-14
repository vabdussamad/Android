import UIKit
import React
import React_RCTAppDelegate
import ReactAppDependencyProvider

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  var window: UIWindow?

  var reactNativeDelegate: ReactNativeDelegate?
  var reactNativeFactory: RCTReactNativeFactory?

  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    let delegate = ReactNativeDelegate()
    let factory = RCTReactNativeFactory(delegate: delegate)
    delegate.dependencyProvider = RCTAppDependencyProvider()

    reactNativeDelegate = delegate
    reactNativeFactory = factory

    window = UIWindow(frame: UIScreen.main.bounds)

    factory.startReactNative(
      withModuleName: "airbik",
      in: window,
      launchOptions: launchOptions
    )

    return true
  }
}

class ReactNativeDelegate: RCTDefaultReactNativeFactoryDelegate {
  override func sourceURL(for bridge: RCTBridge) -> URL? {
    self.bundleURL()
  }

override func bundleURL() -> URL? {
#if DEBUG
  // Use localhost for Simulator. If you run on a device, replace "localhost"
  // with your Mac’s LAN IP (e.g., 192.168.1.23).
  return URL(string: "http://localhost:9091/index.bundle?platform=ios&dev=true&minify=false")
  //return URL(string: "http://192.168.7.211:9091/index.bundle?platform=ios&dev=true&minify=false")
#else
  return Bundle.main.url(forResource: "main", withExtension: "jsbundle")
#endif
}

}
