internal import ExpoModulesCore
import SwiftUI
import UIKit

final class VoelScreenProps: ExpoSwiftUI.ViewProps {
  @Field var entryId: String = ""
}

struct VoelScreenView: ExpoSwiftUI.View {
  @ObservedObject var props: VoelScreenProps

  init(props: VoelScreenProps) { self.props = props }

  var body: some View { Children() }
}

final class VoelStackProps: ExpoSwiftUI.ViewProps {
  @Field var entryIds: [String] = []
  @Field var titles: [String] = []
  @Field var blocked: Bool = false
  @Field var active: Bool = true
  var onPop = EventDispatcher()
  var onDisposed = EventDispatcher()
}

struct VoelStackView: ExpoSwiftUI.View {
  @ObservedObject var props: VoelStackProps

  init(props: VoelStackProps) { self.props = props }

  var body: some View {
    VoelNavigationController(props: props)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
  }
}

private struct VoelNavigationController: UIViewControllerRepresentable {
  @ObservedObject var props: VoelStackProps

  func makeCoordinator() -> Coordinator { Coordinator() }

  func makeUIViewController(context: Context) -> UINavigationController {
    let navigation = UINavigationController()
    // UIKit creates the pop recognizers when its view loads.
    navigation.loadViewIfNeeded()
    navigation.delegate = context.coordinator
    navigation.interactivePopGestureRecognizer?.delegate = context.coordinator
    if #available(iOS 26.0, *) {
      navigation.interactiveContentPopGestureRecognizer?.delegate = context.coordinator
    }
    context.coordinator.navigation = navigation
    return navigation
  }

  func updateUIViewController(_ navigation: UINavigationController, context: Context) {
    context.coordinator.update(props)
  }

  final class Coordinator: NSObject, UINavigationControllerDelegate, UIGestureRecognizerDelegate {
    weak var navigation: UINavigationController?
    private var props: VoelStackProps?
    private var controllers: [String: UIHostingController<AnyView>] = [:]
    private var shown: [String] = []
    private var applying = false

    func update(_ props: VoelStackProps) {
      self.props = props
      guard let navigation, !props.entryIds.isEmpty else { return }
      let screens = props.children?.compactMap { $0.childView as? VoelScreenView } ?? []
      for screen in screens {
        let id = screen.props.entryId
        let content = AnyView(screen)
        if let controller = controllers[id] {
          controller.rootView = content
        } else {
          controllers[id] = UIHostingController(rootView: content)
        }
      }
      let desired = props.entryIds.compactMap { controllers[$0] }
      guard desired.count == props.entryIds.count else { return }
      for (index, controller) in desired.enumerated() {
        controller.title = props.titles.indices.contains(index) ? props.titles[index] : ""
        controller.navigationItem.backButtonDisplayMode = .minimal
        // Keep UIKit's normal tap and history menu; only replace the action while disabled.
        controller.navigationItem.backAction = index > 0 && (props.blocked || !props.active)
          ? UIAction(title: "Back", attributes: [.disabled]) { _ in }
          : nil
      }
      // Disabling backAction alone does not disable UIKit's back-history menu.
      navigation.navigationBar.isUserInteractionEnabled = !props.blocked && props.active
      let canPop = !props.blocked && props.active && desired.count > 1
      navigation.interactivePopGestureRecognizer?.isEnabled = canPop
      if #available(iOS 26.0, *) {
        navigation.interactiveContentPopGestureRecognizer?.isEnabled = canPop
      }
      guard navigation.transitionCoordinator == nil else { return }
      guard navigation.viewControllers != desired else {
        disposeRemoved()
        return
      }
      applying = true
      shown = props.entryIds
      navigation.setViewControllers(desired, animated: !navigation.viewControllers.isEmpty)
      applying = false
    }

    func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
      guard let props, let navigation else { return false }
      return props.active && !props.blocked && navigation.viewControllers.count > 1 && navigation.transitionCoordinator == nil
    }

    func navigationController(_ navigationController: UINavigationController, didShow viewController: UIViewController, animated: Bool) {
      guard let props else { return }
      let actual = navigationController.viewControllers.compactMap { controller in
        controllers.first { $0.value === controller }?.key
      }
      if !applying, actual.count < shown.count, actual == Array(shown.prefix(actual.count)), let from = shown.last {
        // Reconcile completed button, menu, and gesture pops; cancellations keep the stack.
        shown = actual
        props.onPop(["from": from, "index": actual.count - 1])
        return
      }
      shown = actual
      disposeRemoved()
      // A new Effect commit may have arrived during the transition.
      if actual != props.entryIds { update(props) }
    }

    private func disposeRemoved() {
      guard let props else { return }
      let removed = controllers.keys.filter { !shown.contains($0) && !props.entryIds.contains($0) }
      for id in removed {
        controllers.removeValue(forKey: id)
        props.onDisposed(["entryId": id])
      }
    }
  }
}

final class VoelStack: Module {
  func definition() -> ModuleDefinition {
    View(VoelStackView.self)
    View(VoelScreenView.self)
  }
}
