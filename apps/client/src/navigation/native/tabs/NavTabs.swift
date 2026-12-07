internal import ExpoModulesCore
import UIKit

enum NavTabRole: String, Enumerable {
  case standard
  case search
}

struct NavTabSymbol: Record {
  @Field var `default`: String = ""
  @Field var selected: String = ""
}

struct NavTabItem: Record {
  @Field var key: String = ""
  @Field var title: String = ""
  @Field var role: NavTabRole = .standard
  // Only sent for the standard role.
  @Field var sfSymbol: NavTabSymbol = NavTabSymbol()
}

final class NavTabsView: ExpoView, UITabBarControllerDelegate {
  let onTabSelected = EventDispatcher()
  let onTabReselected = EventDispatcher()

  private let tabBarController = UITabBarController()
  private var stacks: [NavStackView] = []
  private var containers: [String: NavContainerController] = [:]
  private var builtKeys: [String] = []
  private var isUpdateScheduled = false
  private var userSelections = 0
  private weak var userTappedTab: AnyObject?

  var items: [NavTabItem] = [] {
    didSet { scheduleUpdate() }
  }
  var selected = ""
  var counter = 0

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    tabBarController.delegate = self
    addSubview(tabBarController.view)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    tabBarController.view.frame = bounds
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil {
      tabBarController.willMove(toParent: nil)
      tabBarController.removeFromParent()
      return
    }
    guard tabBarController.parent == nil, let parent = parentViewController else {
      return
    }
    parent.addChild(tabBarController)
    tabBarController.didMove(toParent: parent)
    applySelection()
  }

  override func mountChildComponentView(_ childComponentView: UIView, index: Int) {
    guard let stack = childComponentView as? NavStackView else {
      return
    }
    stacks.append(stack)
    scheduleUpdate()
  }

  override func unmountChildComponentView(_ childComponentView: UIView, index: Int) {
    stacks.removeAll { $0 === childComponentView }
    childComponentView.removeFromSuperview()
    scheduleUpdate()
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

  private func container(for key: String) -> NavContainerController {
    if let container = containers[key] {
      return container
    }
    let container = NavContainerController()
    containers[key] = container
    return container
  }

  private func update() {
    for item in items {
      container(for: item.key).content = stacks.first { $0.tab == item.key }
    }
    let keys = items.map(\.key)
    if keys != builtKeys {
      builtKeys = keys
      buildTabs()
    }
    applySelection()
  }

  private func buildTabs() {
    if #available(iOS 18.0, *) {
      tabBarController.tabs = items.map { item in
        let container = container(for: item.key)
        switch item.role {
        case .search:
          let tab = UISearchTab { _ in container }
          tab.title = item.title
          return tab
        case .standard:
          return UITab(
            title: item.title,
            image: UIImage(systemName: item.sfSymbol.default),
            identifier: item.key
          ) { _ in container }
        }
      }
    } else {
      tabBarController.viewControllers = items.map { item in
        let container = container(for: item.key)
        let (image, selectedImage) =
          switch item.role {
          case .search: ("magnifyingglass", "magnifyingglass")
          case .standard: (item.sfSymbol.default, item.sfSymbol.selected)
          }
        container.tabBarItem = UITabBarItem(
          title: item.title,
          image: UIImage(systemName: image),
          selectedImage: UIImage(systemName: selectedImage)
        )
        return container
      }
    }
  }

  func applySelection() {
    guard counter >= userSelections else {
      return
    }
    if #available(iOS 18.0, *) {
      if let tab = tabFor(key: selected), tabBarController.selectedTab !== tab {
        tabBarController.selectedTab = tab
      }
    } else if let index = items.firstIndex(where: { $0.key == selected }), tabBarController.selectedIndex != index {
      tabBarController.selectedIndex = index
    }
    updateImages()
  }

  @available(iOS 18.0, *)
  private func tabFor(key: String) -> UITab? {
    guard let index = items.firstIndex(where: { $0.key == key }), index < tabBarController.tabs.count else {
      return nil
    }
    return tabBarController.tabs[index]
  }

  private func updateImages() {
    guard #available(iOS 18.0, *) else {
      return
    }
    for (item, tab) in zip(items, tabBarController.tabs) where item.role == .standard {
      let selected = tab === tabBarController.selectedTab
      tab.image = UIImage(systemName: selected ? item.sfSymbol.selected : item.sfSymbol.default)
    }
  }

  @available(iOS 18.0, *)
  private func key(of tab: UITab) -> String? {
    guard let index = tabBarController.tabs.firstIndex(where: { $0 === tab }), index < items.count else {
      return nil
    }
    return items[index].key
  }

  @available(iOS 18.0, *)
  func tabBarController(_ tabBarController: UITabBarController, shouldSelectTab tab: UITab) -> Bool {
    if tab === tabBarController.selectedTab {
      if let key = key(of: tab) {
        onTabReselected(["key": key])
      }
      return false
    }
    userTappedTab = tab
    return true
  }

  @available(iOS 18.0, *)
  func tabBarController(_ tabBarController: UITabBarController, didSelectTab selectedTab: UITab, previousTab: UITab?) {
    guard selectedTab === userTappedTab, let key = key(of: selectedTab) else {
      updateImages()
      return
    }
    userTappedTab = nil
    userSelections += 1
    updateImages()
    onTabSelected(["key": key, "counter": userSelections])
  }

  func tabBarController(_ tabBarController: UITabBarController, shouldSelect viewController: UIViewController) -> Bool {
    if #available(iOS 18.0, *) {
      return true
    }
    if viewController === tabBarController.selectedViewController {
      if let index = tabBarController.viewControllers?.firstIndex(of: viewController), index < items.count {
        onTabReselected(["key": items[index].key])
      }
      return false
    }
    userTappedTab = viewController
    return true
  }

  func tabBarController(_ tabBarController: UITabBarController, didSelect viewController: UIViewController) {
    if #available(iOS 18.0, *) {
      return
    }
    guard viewController === userTappedTab, let index = tabBarController.viewControllers?.firstIndex(of: viewController), index < items.count else {
      return
    }
    userTappedTab = nil
    userSelections += 1
    onTabSelected(["key": items[index].key, "counter": userSelections])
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

final class NavTabs: Module {
  public func definition() -> ModuleDefinition {
    View(NavTabsView.self) {
      Events("onTabSelected", "onTabReselected")

      Prop("tabs") { (view: NavTabsView, tabs: [NavTabItem]) in
        view.items = tabs
      }
      Prop("selected") { (view: NavTabsView, selected: String) in
        view.selected = selected
      }
      Prop("counter") { (view: NavTabsView, counter: Int) in
        view.counter = counter
      }
      OnViewDidUpdateProps { (view: NavTabsView) in
        view.scheduleUpdate()
      }
    }
  }
}
