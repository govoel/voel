internal import ExpoModulesCore
import UIKit

final class NavSheetView: ExpoView, UIAdaptivePresentationControllerDelegate {
  let onDismissed = EventDispatcher()
  let onDismissAttempted = EventDispatcher()
  let onTransitionEnd = EventDispatcher()

  let controller = NavContainerController()
  var wantsPresented = true {
    didSet { SheetPresenter.shared.setNeedsSync() }
  }
  var preventDismiss = false {
    didSet { controller.isModalInPresentation = preventDismiss }
  }
  private var hasReportedTransitionEnd = false
  private(set) var isNativelyDismissed = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isHidden = true
    controller.modalPresentationStyle = .pageSheet
  }

  var isShown: Bool {
    controller.presentingViewController != nil
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil {
      SheetPresenter.shared.unregister(self)
    } else {
      SheetPresenter.shared.register(self)
    }
  }

  override func mountChildComponentView(_ childComponentView: UIView, index: Int) {
    controller.content = childComponentView
  }

  override func unmountChildComponentView(_ childComponentView: UIView, index: Int) {
    if controller.content === childComponentView {
      controller.content = nil
    }
    childComponentView.removeFromSuperview()
  }

  func prepareForPresentation() {
    controller.presentationController?.delegate = self
  }

  func reportTransitionEnd() {
    guard !hasReportedTransitionEnd else {
      return
    }
    hasReportedTransitionEnd = true
    onTransitionEnd([:])
  }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    isNativelyDismissed = true
    onDismissed([:])
    SheetPresenter.shared.setNeedsSync()
  }

  func presentationControllerDidAttemptToDismiss(_ presentationController: UIPresentationController) {
    onDismissAttempted([:])
  }
}

/// Presents and dismisses the mounted sheets one at a time, as UIKit allows, in the order they were mounted.
@MainActor
final class SheetPresenter {
  static let shared = SheetPresenter()

  private var sheets: [NavSheetView] = []
  private var isBusy = false
  private var isSyncScheduled = false

  func register(_ sheet: NavSheetView) {
    if !sheets.contains(where: { $0 === sheet }) {
      sheets.append(sheet)
    }
    setNeedsSync()
  }

  func unregister(_ sheet: NavSheetView) {
    sheets.removeAll { $0 === sheet }
    if sheet.isShown, !sheet.controller.isBeingDismissed {
      sheet.controller.presentingViewController?.dismiss(animated: false)
    }
    setNeedsSync()
  }

  func setNeedsSync() {
    guard !isSyncScheduled else {
      return
    }
    isSyncScheduled = true
    DispatchQueue.main.async { [weak self] in
      self?.isSyncScheduled = false
      self?.sync()
    }
  }

  private func sync() {
    guard !isBusy else {
      return
    }
    for sheet in sheets where !sheet.wantsPresented && !sheet.isShown {
      sheet.reportTransitionEnd()
    }
    // Dismissing the lowest leaving sheet dismisses the ones above it too.
    if let leaving = sheets.first(where: { !$0.wantsPresented && $0.isShown }),
      let presenting = leaving.controller.presentingViewController
    {
      isBusy = true
      presenting.dismiss(animated: true) { [weak self] in
        self?.isBusy = false
        self?.sync()
      }
      return
    }
    if let next = sheets.first(where: { $0.wantsPresented && !$0.isNativelyDismissed && !$0.isShown }),
      let presenter = topController(from: next.window?.rootViewController)
    {
      isBusy = true
      next.prepareForPresentation()
      presenter.present(next.controller, animated: true) { [weak self] in
        self?.isBusy = false
        self?.sync()
      }
    }
  }

  private func topController(from root: UIViewController?) -> UIViewController? {
    var top = root
    while let presented = top?.presentedViewController, !presented.isBeingDismissed {
      top = presented
    }
    return top
  }
}

final class NavSheet: Module {
  public func definition() -> ModuleDefinition {
    View(NavSheetView.self) {
      Events("onDismissed", "onDismissAttempted", "onTransitionEnd")

      Prop("presented") { (view: NavSheetView, presented: Bool) in
        view.wantsPresented = presented
      }
      Prop("preventDismiss") { (view: NavSheetView, preventDismiss: Bool) in
        view.preventDismiss = preventDismiss
      }
    }
  }
}
