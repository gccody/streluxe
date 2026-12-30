sub init()
    m.top.itemComponentName = "MenuItem"
    m.top.itemSpacing = [0, 8]
    m.top.drawFocusFeedback = false
    m.top.vertFocusAnimationStyle = "floatingFocus"
    m.top.observeFieldScoped("itemFocused", "arrived")
end sub

sub load(items as object)
    tree = CreateObject("roSGNode", "ListNode")
    for each item in items
        tree.createChild("MenuNode").setFields(item)
    end for
    m.top.content = tree
    listen(tree)
    m.top.focused = tree.getChild(0)
end sub

sub arrived()
    m.top.focused = m.top.content.getChild(m.top.itemFocused)
end sub
