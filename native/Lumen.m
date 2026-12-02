// Lumen.m — the native shell.
//
// Two windows of its own: the operator console, and an output window that
// puts itself on the projector. No browser, no dragging a window between
// screens, no pressing F for fullscreen.
//
// This only works because the output screen now takes its state from the
// server rather than from the window that opened it, so these two web views
// never need to talk to each other.
//
// Objective-C rather than Swift because this machine's Command Line Tools
// ship a duplicated Swift module map that stops swiftc dead; clang is fine.

#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

static NSString *LumenBaseURLString(void) {
    // The server writes down the port it settled on.
    NSString *portFile = [NSHomeDirectory()
        stringByAppendingPathComponent:@"Library/Application Support/Lumen/port"];
    NSString *text = [NSString stringWithContentsOfFile:portFile
                                               encoding:NSUTF8StringEncoding
                                                  error:nil];
    NSString *port = [text stringByTrimmingCharactersInSet:
                      [NSCharacterSet whitespaceAndNewlineCharacterSet]];
    if (port.length == 0) port = @"8731";
    return [NSString stringWithFormat:@"http://localhost:%@/", port];
}

static WKWebView *LumenMakeWebView(void) {
    WKWebViewConfiguration *config = [[WKWebViewConfiguration alloc] init];
    config.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
    [config.preferences setValue:@YES forKey:@"developerExtrasEnabled"];

    WKWebView *view = [[WKWebView alloc] initWithFrame:NSZeroRect configuration:config];
    view.allowsBackForwardNavigationGestures = NO;
    [view setValue:@NO forKey:@"drawsBackground"];
    return view;
}

@interface LumenDelegate : NSObject <NSApplicationDelegate>
@property (strong) NSWindow *consoleWindow;
@property (strong) NSWindow *outputWindow;
@property (strong) WKWebView *console;
@property (strong) WKWebView *output;
@end

@implementation LumenDelegate

- (void)applicationDidFinishLaunching:(NSNotification *)note {
    [self buildMenu];

    NSString *base = LumenBaseURLString();

    self.console = LumenMakeWebView();
    self.consoleWindow = [[NSWindow alloc]
        initWithContentRect:NSMakeRect(0, 0, 1440, 900)
                  styleMask:(NSWindowStyleMaskTitled | NSWindowStyleMaskClosable |
                             NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable)
                    backing:NSBackingStoreBuffered
                      defer:NO];
    self.consoleWindow.title = @"Lumen";
    self.consoleWindow.contentView = self.console;
    [self.consoleWindow center];
    [self.consoleWindow setFrameAutosaveName:@"LumenConsole"];
    [self.consoleWindow makeKeyAndOrderFront:nil];

    [self.console loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:base]]];
    [NSApp activateIgnoringOtherApps:YES];
}

- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)app {
    return YES;
}

#pragma mark - the projector

/* The screen the console is NOT on. With a single display we still open the
   window, so it can be checked before Sunday rather than during it. */
- (NSScreen *)projectorScreen {
    NSArray<NSScreen *> *screens = [NSScreen screens];
    if (screens.count < 2) return screens.firstObject;
    NSScreen *consoleScreen = self.consoleWindow.screen ?: screens.firstObject;
    for (NSScreen *s in screens) {
        if (![s isEqual:consoleScreen]) return s;
    }
    return screens.lastObject;
}

- (void)toggleOutput:(id)sender {
    if (self.outputWindow) {
        [self.outputWindow close];
        self.outputWindow = nil;
        self.output = nil;
        return;
    }

    NSScreen *screen = [self projectorScreen];
    NSRect frame = screen ? screen.frame : NSMakeRect(0, 0, 1280, 720);

    self.output = LumenMakeWebView();
    NSWindow *window = [[NSWindow alloc] initWithContentRect:frame
                                                   styleMask:NSWindowStyleMaskBorderless
                                                     backing:NSBackingStoreBuffered
                                                       defer:NO];
    window.contentView = self.output;
    window.backgroundColor = [NSColor blackColor];
    window.releasedWhenClosed = NO;
    window.collectionBehavior = (NSWindowCollectionBehaviorFullScreenPrimary |
                                 NSWindowCollectionBehaviorCanJoinAllSpaces);
    [window setFrame:frame display:YES];
    [window makeKeyAndOrderFront:nil];

    NSString *url = [LumenBaseURLString() stringByAppendingString:@"audience.html"];
    [self.output loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:url]]];

    self.outputWindow = window;

    // Fill the projector without anyone having to do anything.
    if ([NSScreen screens].count > 1) {
        [window toggleFullScreen:nil];
    }
}

- (void)reloadAll:(id)sender {
    [self.console reload];
    [self.output reload];
}

#pragma mark - menu

- (void)buildMenu {
    NSMenu *main = [[NSMenu alloc] init];

    NSMenuItem *appItem = [[NSMenuItem alloc] init];
    NSMenu *appMenu = [[NSMenu alloc] init];
    [appMenu addItemWithTitle:@"Hide Lumen" action:@selector(hide:) keyEquivalent:@"h"];
    [appMenu addItem:[NSMenuItem separatorItem]];
    [appMenu addItemWithTitle:@"Quit Lumen" action:@selector(terminate:) keyEquivalent:@"q"];
    appItem.submenu = appMenu;
    [main addItem:appItem];

    NSMenuItem *screenItem = [[NSMenuItem alloc] init];
    NSMenu *screenMenu = [[NSMenu alloc] initWithTitle:@"Screen"];
    NSMenuItem *toggle = [[NSMenuItem alloc] initWithTitle:@"Output Screen"
                                                    action:@selector(toggleOutput:)
                                             keyEquivalent:@"o"];
    toggle.keyEquivalentModifierMask = NSEventModifierFlagCommand | NSEventModifierFlagShift;
    toggle.target = self;
    [screenMenu addItem:toggle];

    NSMenuItem *reloadItem = [[NSMenuItem alloc] initWithTitle:@"Reload"
                                                        action:@selector(reloadAll:)
                                                 keyEquivalent:@"r"];
    reloadItem.target = self;
    [screenMenu addItem:reloadItem];
    screenItem.submenu = screenMenu;
    [main addItem:screenItem];

    NSMenuItem *editItem = [[NSMenuItem alloc] init];
    NSMenu *editMenu = [[NSMenu alloc] initWithTitle:@"Edit"];
    [editMenu addItemWithTitle:@"Cut" action:@selector(cut:) keyEquivalent:@"x"];
    [editMenu addItemWithTitle:@"Copy" action:@selector(copy:) keyEquivalent:@"c"];
    [editMenu addItemWithTitle:@"Paste" action:@selector(paste:) keyEquivalent:@"v"];
    [editMenu addItemWithTitle:@"Select All" action:@selector(selectAll:) keyEquivalent:@"a"];
    editItem.submenu = editMenu;
    [main addItem:editItem];

    NSApp.mainMenu = main;
}

@end

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        NSApplication *app = [NSApplication sharedApplication];
        LumenDelegate *delegate = [[LumenDelegate alloc] init];
        app.delegate = delegate;
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        // keep the delegate alive for the life of the process
        CFRetain((__bridge CFTypeRef)delegate);
        [app run];
    }
    return 0;
}
