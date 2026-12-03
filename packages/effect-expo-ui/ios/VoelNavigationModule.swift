import ExpoModulesCore
import SwiftUI
import UIKit

public final class VoelNavigationModule: Module {
  public func definition() -> ModuleDefinition {
    Name("VoelNavigation")
    View(Stack.self)
    View(Destination.self)
  }
}

final class StackProps: ExpoSwiftUI.ViewProps {
  @Field var commandPath: [String] = ["home"]
  @Field var retainedPath: [String] = ["home"]
  @Field var commandRevision: Int = 0
  @Field var interactive: Bool = true
  var onNavigation = EventDispatcher()
}

final class DestinationProps: ExpoSwiftUI.ViewProps {
  @Field var entryId: String = ""
}

struct Destination: ExpoSwiftUI.View {
  @ObservedObject var props: DestinationProps
  init(props: DestinationProps) { self.props = props }
  var body: some View { Children() }
}

@MainActor
private final class StackController: ObservableObject {
  @Published private(set) var path: [String] = []
  private var commandRevision = -1
  private var removed: [String] = []
  private var exited: [String] = []
  // A replacement presentation can overlap teardown of the previous observer.
  // Its late callbacks must not clear the new observer for the same entry ID.
  private var appearing: [String: Set<ObjectIdentifier>] = [:]
  var notify: ([String: Any]) -> Void = { _ in }

  func applyCommand(_ requested: [String], revision: Int, retained: [String]) {
    guard revision >= commandRevision else { return }
    let retainedIds = Set(retained)
    guard !requested.isEmpty, Set(requested).count == requested.count,
      retainedIds.count == retained.count, retained.first == requested.first,
      requested.allSatisfy({ retainedIds.contains($0) }),
      path.isEmpty || requested.first == path.first else {
      NSLog("VoelNavigation rejected stack command; reset by mounting a new stack")
      return
    }
    removed.removeAll { !retainedIds.contains($0) }
    exited.removeAll { !retainedIds.contains($0) }
    if path.isEmpty {
      // A recreated native stack cannot still be animating an old instance's exits.
      removed = retained.filter { !requested.contains($0) }
      exited = removed
    }
    if revision > commandRevision {
      commandRevision = revision
      let next = requested.filter { !removed.contains($0) }
      withAnimation { moveTo(next) }
    }
    let unseen = retained.filter { !path.contains($0) && !removed.contains($0) }
    if !unseen.isEmpty {
      removed.append(contentsOf: unseen)
      publish()
    }
    finishDisappeared()
  }

  func nativePathChanged(_ destinations: [String]) {
    guard let root = path.first else { return }
    moveTo([root] + destinations)
  }

  func willAppear(_ id: String, observer: ObjectIdentifier) {
    appearing[id, default: []].insert(observer)
  }

  func didDisappear(_ id: String, observer: ObjectIdentifier) {
    appearing[id]?.remove(observer)
    if appearing[id]?.isEmpty == true { appearing.removeValue(forKey: id) }
    finishDisappeared()
  }

  private func moveTo(_ next: [String]) {
    guard !next.isEmpty else { return }
    // Resign while the outgoing view still exists, even when JS is stalled.
    if path != next {
      UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
    }
    for id in path where !next.contains(id) && !removed.contains(id) { removed.append(id) }
    path = next
    publish()
    finishDisappeared()
  }

  private func finishDisappeared() {
    let done = removed.filter { appearing[$0] == nil && !exited.contains($0) }
    guard !done.isEmpty else { return }
    exited.append(contentsOf: done)
    publish()
  }

  private func publish() { notify(["path": path, "removed": removed, "exited": exited]) }
}

// Unlike SwiftUI onDisappear, UIKit's completed appearance transition is an explicit
// lifetime boundary. A cancelled interactive pop must never release its destination.
private struct TransitionObserver: UIViewControllerRepresentable {
  let id: String
  let controller: StackController

  func makeUIViewController(context: Context) -> ObserverController {
    ObserverController(id: id, stack: controller)
  }
  func updateUIViewController(_ controller: ObserverController, context: Context) {}
  static func dismantleUIViewController(_ controller: ObserverController, coordinator: ()) {
    // A hidden/replaced presentation can destroy this observer during a cancelled
    // UIKit transition without viewDidDisappear or a successful completion.
    controller.unmounted()
  }

  final class ObserverController: UIViewController {
    private let entryId: String
    private let stack: StackController

    init(id: String, stack: StackController) {
      entryId = id
      self.stack = stack
      super.init(nibName: nil, bundle: nil)
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) is unsupported") }
    func unmounted() { stack.didDisappear(entryId, observer: ObjectIdentifier(self)) }
    override func loadView() {
      view = UIView()
      view.isUserInteractionEnabled = false
      view.backgroundColor = .clear
    }
    override func viewWillAppear(_ animated: Bool) {
      super.viewWillAppear(animated)
      stack.willAppear(entryId, observer: ObjectIdentifier(self))
    }
    override func viewWillDisappear(_ animated: Bool) {
      super.viewWillDisappear(animated)
      view.window?.endEditing(true)
      transitionCoordinator?.animate(alongsideTransition: nil) { [weak self] context in
        guard let self, !context.isCancelled else { return }
        self.stack.didDisappear(self.entryId, observer: ObjectIdentifier(self))
      }
    }
    override func viewDidDisappear(_ animated: Bool) {
      super.viewDidDisappear(animated)
      stack.didDisappear(entryId, observer: ObjectIdentifier(self))
    }
  }
}

struct Stack: ExpoSwiftUI.View {
  @ObservedObject var props: StackProps
  @StateObject private var controller = StackController()

  init(props: StackProps) { self.props = props }

  var body: some View {
    // TabView/sheet own visibility and modal accessibility. Keep one navigation
    // identity so changing input ownership never resets native scroll/gesture state.
    navigation
    .disabled(!props.interactive)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .onAppear {
      controller.notify = { props.onNavigation($0) }
      controller.applyCommand(props.commandPath, revision: props.commandRevision, retained: props.retainedPath)
    }
    .onChange(of: props.commandRevision) { revision in
      controller.applyCommand(props.commandPath, revision: revision, retained: props.retainedPath)
    }
    .onChange(of: props.retainedPath) { retained in
      controller.applyCommand(props.commandPath, revision: props.commandRevision, retained: retained)
    }
    .allowsHitTesting(props.interactive)
    .onChange(of: props.interactive) { interactive in
      if !interactive {
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
      }
    }
  }

  private var navigation: some View {
    SwiftUI.NavigationStack(path: Binding(
      get: { Array(controller.path.dropFirst()) },
      set: { if props.interactive { controller.nativePathChanged($0) } }
    )) {
      destination(controller.path.first ?? props.commandPath.first ?? "home")
        .navigationDestination(for: String.self) { destination($0) }
    }
  }

  private func destination(_ id: String) -> some View {
    Group {
      if let child = props.children?.first(where: { child in
        unwrap(child)?.props.entryId == id
      }), let content = unwrap(child) {
        content
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(Color(uiColor: .systemBackground))
    .background(TransitionObserver(id: id, controller: controller).frame(width: 0, height: 0))
  }

  private func unwrap(_ child: any ExpoSwiftUI.AnyChild) -> Destination? {
    if let destination = child.childView as? Destination { return destination }
    return (child.childView as? ExpoSwiftUI.ViewWrapper)?.getWrappedView() as? Destination
  }
}
