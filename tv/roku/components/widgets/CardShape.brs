' The size of each kind of card. A cell leaves 8 pixels around the art for the focus ring,
' so nothing is ever drawn outside it.

function cardShape(style as string) as object
    if style = "wide" then return {art: [355, 200], left: 8, cell: [371, 216], size: "w355_and_h200_multi_faces"}
    if style = "continue" then return {art: [355, 200], left: 8, cell: [371, 262], size: "w355_and_h200_multi_faces"}
    if style = "ranked" then return {art: [220, 330], left: 140, cell: [368, 346], size: "w220_and_h330_face"}
    if style = "person" then return {art: [180, 240], left: 8, cell: [196, 334], size: "w220_and_h330_face"}
    return {art: [220, 330], left: 8, cell: [236, 346], size: "w220_and_h330_face"}
end function
