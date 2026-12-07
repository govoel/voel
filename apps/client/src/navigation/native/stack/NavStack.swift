internal import ExpoModulesCore
import UIKit

final class NavStackView: ExpoView {
  let onDismissed = EventDispatcher()
  let onTransitionEnd = EventDispatcher()

  var tab: String?

  private let navigationController = UINavigationController()
  private var screens: [NavScreenView] = []
  private var isUpdateScheduled = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    addSubview(navigationController.view)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    navigationController.view.frame = bounds
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil {
      navigationController.willMove(toParent: nil)
      navigationController.removeFromParent()
      return
    }
    guard navigationController.parent == nil, let parent = parentViewController else {
      return
    }
    parent.addChild(navigationController)
    navigationController.didMove(toParent: parent)
  }

  override func mountChildComponentView(_ childComponentView: UIView, index: Int) {
    guard let screen = childComponentView as? NavScreenView else {
      return
    }
    screen.stack = self
    screens.insert(screen, at: min(index, screens.count))
    scheduleUpdate()
  }

  override func unmountChildComponentView(_ childComponentView: UIView, index: Int) {
    guard let screen = childComponentView as? NavScreenView else {
      return
    }
    screens.removeAll { $0 === screen }
    screen.stack = nil
    screen.removeFromSuperview()
    screen.breakControllerRetainCycle()
    scheduleUpdate()
  }

  func screenWasRemoved(_ screen: NavScreenView) {
    guard screens.contains(where: { $0 === screen }) else {
      return
    }
    if screen.isLeaving {
      reportTransitionEnd(screen)
    } else if !screen.isNativelyDismissed {
      screen.isNativelyDismissed = true
      onDismissed(["screenKey": screen.screenKey])
    }
  }

  private func reportTransitionEnd(_ screen: NavScreenView) {
    guard !screen.hasReportedTransitionEnd else {
      return
    }
    screen.hasReportedTransitionEnd = true
    onTransitionEnd(["screenKey": screen.screenKey])
  }

  func scheduleUpdate() {
    guard !isUpdateScheduled else {
      return
    }
    isUpdateScheduled = true
    DispatchQueue.main.async { [weak self] in
      self?.isUpdateScheduled = false
      self?.update()
    }
  }

  private func update() {
    // Changing the controllers during a push, pop or swipe-back breaks it; try again once it ends.
    if let coordinator = navigationController.transitionCoordinator {
      coordinator.animate(alongsideTransition: nil) { [weak self] _ in self?.scheduleUpdate() }
      return
    }
    let shown = screens.filter { !$0.isLeaving && !$0.isNativelyDismissed }
    let controllers = shown.map(\.controller)
    if !controllers.isEmpty, controllers != navigationController.viewControllers {
      let animated = window != nil && !navigationController.viewControllers.isEmpty
      navigationController.setViewControllers(controllers, animated: animated)
    }
    for screen in screens where screen.isLeaving && screen.controller.parent == nil {
      reportTransitionEnd(screen)
    }
  }

  private var parentViewController: UIViewController? {
    var responder: UIResponder? = self
    while let next = responder?.next {
      if let controller = next as? UIViewController {
        return controller
      }
      responder = next
    }
    return nil
  }
}

final class NavContainerController: UIViewController {
  private var lastSize = CGSize.zero

  var content: UIView? {
    didSet {
      guard oldValue !== content else {
        return
      }
      oldValue?.removeFromSuperview()
      if let content {
        view.addSubview(content)
        lastSize = .zero
        view.setNeedsLayout()
      }
    }
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    guard let content else {
      return
    }
    content.frame = view.bounds
    if view.bounds.size != lastSize, let expoView = content as? ExpoView {
      lastSize = view.bounds.size
      expoView.setViewSize(view.bounds.size)
    }
  }
}

final class NavStack: Module {
  public func definition() -> ModuleDefinition {
    View(NavStackView.self) {
      Events("onDismissed", "onTransitionEnd")

      Prop("tab") { (view: NavStackView, tab: String?) in
        view.tab = tab
      }
    }
  }
}
